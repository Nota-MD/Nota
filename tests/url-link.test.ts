/**
 * `src/editor/url-link.ts`（裸 URL ＋ 粘贴网址包链接）的**可运行**测试集。
 * 2026-09-28 写，与那个文件同批落地。
 *
 * # 跑法
 *
 * ```sh
 * npx esbuild tests/url-link.test.ts --bundle --platform=node --format=esm \
 *   --outfile=/tmp/nota-测试/url-link.mjs
 * node /tmp/nota-测试/url-link.mjs
 * ```
 *
 * # 这份测试盯的是什么
 *
 * 这一格的对错**全在判据上**，而且两个方向都会出事：
 *
 * - **认多了**：`README.md` 变成链接——"把用户写的普通文字改成一个链接"是
 *   这件事唯一不能犯的错。所以第一组把**每一条不该认的**都钉住
 *   （裸域名、带空格的、危险协议、没写完的）。
 * - **认少了 / 位置算错**：链接包住了 URL 前面那颗空格、或者第一个字符被切掉。
 *   第五组拿 {@link 裸URL正则} **真跑一遍匹配**，再按输入规则那份算法算出区间，
 *   用切片验证——**偏移那套算术是这份文件最容易错的地方**（它由
 *   `prosemirror-inputrules` 的"从光标反推"决定，写错了不报错，只是包歪）。
 *
 * # ⚠️ 这份测试**证明不了**什么
 *
 * - ⚠️ **「打完一行网址再敲空格，屏幕上真变成链接」没验**：`自动链接输入()` 只
 *   验到"挂了 1 条规则"。真跑要 `Editor.make()` ＋ 真 DOM（本仓没有 jsdom）。
 * - ⚠️ **`贴上网址事务` 没验**（它要一个真 `EditorState`）：于是
 *   "选中一段再粘网址会包住它"这条主路径是空白。⚠️ 它同时被 `paste.ts`
 *   的 `handlePaste` 挡着，也要真 view——**这两条合起来是本文件最大的空白**，
 *   在 `docs/07` 那一项里列成开窗目检。
 * - ⚠️ **「行尾那颗回车不触发」没验**（那是 `prosemirror-inputrules` 的行为，
 *   不是本文件的判据）。
 */

import {
  hasDangerousProtocol,
  NormalizeLink,
  normalizeUrl,
  NormalizeBrowserUrl,
  normalizeExplicitLinkDestination,
  validateExplicitLinkDestination,
  isBareURL,
  splitTailPunctuation,
  bareURLCorrectRule,
  explicitLinkSyntax,
  parseExplicitLinkMarkdown,
  explicitLinkCompletedKey,
  explicitLinkAtClosingParenthesis,
  explicitLinkAtAutoClosedParenthesis,
  explicitLinkAtCursor,
  explicitLinkAtTypedParenthesis,
  explicitLinkAtTrailingWhitespace,
  explicitLinkDrafts,
  commitExplicitLinkDrafts,
  findLinkBeforeCursor,
  linkifiedPastedTextTransaction,
  linkBoundarySpec,
  linkBoundaryMarkSpec,
  selfActionLinkInput,
} from "../src/editor/url-link";
import {
  caretRevealsLink,
  linkSourceDecorations,
  linkSourceContainsSelection,
} from "../src/editor/link-source-reveal";
import { Container, Ctx } from "@milkdown/kit/ctx";
import { Schema } from "@milkdown/kit/prose/model";
import { EditorState, TextSelection } from "@milkdown/kit/prose/state";

/* ── 一支极小的测试工装（与 `auto-correct.test.ts` 同一套长相）── */

let pass = 0;
let fail = 0;
const failed: string[] = [];

function testCase(name: string, body: () => void): void {
  try {
    body();
    pass++;
    console.log(`  ✔ ${name}`);
  } catch (e) {
    fail++;
    failed.push(name);
    console.log(`  ✘ ${name}`);
    console.log(`      ${e instanceof Error ? e.message : String(e)}`);
  }
}

function group(name: string): void {
  console.log(`\n【${name}】`);
}

function equal(actual: unknown, expected: unknown, description: string): void {
  if (actual !== expected) {
    throw new Error(`${description}：期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`);
  }
}

/* ── 一、危险协议 ───────────────────────────────────────────────────── */

group("一、危险协议（一个都不许写成链接）");

testCase("黑名单里的都拦下", () => {
  for (const broken of [
    "javascript:alert(1)",
    "vbscript:msgbox",
    "data:text/html;base64,PHNjcmlwdD4=",
    "file:///etc/passwd",
    "blob:https://a.com/xxx",
  ]) {
    equal(hasDangerousProtocol(broken), true, broken);
    equal(normalizeUrl(broken), null, `${broken} 不该被当网址`);
  }
});

testCase("⚠️ 大小写与空白绕不过去（`java\\tscript:` 也是它）", () => {
  // ⚠️ 浏览器解析 `href` 时会把里面的制表符与换行吃掉，它**仍然是**一条
  // `javascript:`。只判字符串开头就会从这道闸底下钻过去。
  equal(hasDangerousProtocol("JaVaScRiPt:alert(1)"), true, "大小写");
  equal(hasDangerousProtocol("java\tscript:alert(1)"), true, "制表符");
  equal(hasDangerousProtocol("java\nscript:alert(1)"), true, "换行");
  equal(hasDangerousProtocol(" javascript:alert(1)"), true, "前导空格");
});

testCase("⚠️ `mailto:` / `tel:` **放行**（它们是正当协议）", () => {
  equal(hasDangerousProtocol("mailto:a@b.c"), false, "mailto");
  equal(hasDangerousProtocol("tel:+8613800000000"), false, "tel");
  equal(hasDangerousProtocol("https://a.com"), false, "https");
});

/* ── 二、正规化网址（认哪些）────────────────────────────────────────── */

group("二、正规化网址");

testCase("带协议的**原样**给出", () => {
  equal(normalizeUrl("https://a.com/b?c=1#d"), "https://a.com/b?c=1#d", "https");
  equal(normalizeUrl("http://a.com"), "http://a.com", "http 也认");
  equal(normalizeUrl("HTTPS://A.COM/B"), "HTTPS://A.COM/B", "大小写原样（可用性不受影响）");
});

testCase("`www.` 开头的补 https", () => {
  equal(normalizeUrl("www.nota.app"), "https://www.nota.app", "www");
  equal(normalizeUrl("www.nota.app/a/b"), "https://www.nota.app/a/b", "带路径");
});

testCase("邮箱与显式 mailto 地址", () => {
  equal(NormalizeLink("hi@nota.app")?.href, "mailto:hi@nota.app", "bare email");
  equal(NormalizeLink("mailto:hi@nota.app")?.href, "mailto:hi@nota.app", "mailto");
  equal(NormalizeLink("not-an-email@")?.href, undefined, "incomplete address");
});

testCase("前后的空白算干净（trim 掉）", () => {
  equal(normalizeUrl("  https://a.com  "), "https://a.com", "两侧空白");
});

testCase("⚠️ 裸域名**一律不认**（这是故意的，不是漏了）", () => {
  // 认了的话 `README.md` / `node.js` / `index.html` / `图.png` / `v1.2`
  // 全会变成链接。GitHub 认裸域名，代价正是这几类误报。
  for (const text of ["example.com", "README.md", "node.js", "index.html", "v1.2", "a.b"]) {
    equal(normalizeUrl(text), null, text);
  }
});

testCase("中间有空白的不认（「看这里 https://a.com 很有意思」不能整段变链接）", () => {
  equal(normalizeUrl("https://a.com 很有意思"), null, "带尾巴文字");
  equal(normalizeUrl("看 https://a.com"), null, "带前缀文字");
});

testCase("localhost 与 IPv4 放行", () => {
  equal(normalizeUrl("http://localhost:5273/"), "http://localhost:5273/", "localhost+端口");
  equal(normalizeUrl("http://127.0.0.1:8000"), "http://127.0.0.1:8000", "IPv4");
});

testCase("⚠️ `www.v2` / `www.1` 这种半截不认（最后一段要 ≥2 个字母）", () => {
  equal(normalizeUrl("www.v2"), null, "一位 TLD");
  equal(normalizeUrl("www.x"), null, "一位字母 TLD");
  equal(normalizeUrl("www.nota.app"), "https://www.nota.app", "正常域名");
});

testCase("没写完的 / 别的写法一律不认", () => {
  equal(normalizeUrl("https://"), null, "光协议");
  equal(normalizeUrl("//a.com"), null, "协议相对写法");
  equal(normalizeUrl("ftp://a.com"), null, "ftp");
  equal(normalizeUrl(""), null, "空串");
  equal(normalizeUrl("   "), null, "全空白");
});

testCase("`是裸URL` 与 `正规化网址` 是同一个答案", () => {
  // ⚠️ 两路（打字 / 粘贴）共用一条判据，测试也钉住这一点。
  for (const text of ["https://a.com", "www.a.com", "a.com", "", "javascript:x"]) {
    equal(isBareURL(text), normalizeUrl(text) !== null, text);
  }
});

testCase("显式 Markdown 链接允许无协议域名并安全规范化", () => {
  equal(normalizeExplicitLinkDestination("github.com"), "https://github.com", "裸域名");
  equal(
    normalizeExplicitLinkDestination("github.com/a?q=1"),
    "https://github.com/a?q=1",
    "带路径与查询",
  );
  equal(normalizeExplicitLinkDestination("./docs/a.md"), "./docs/a.md", "相对链接");
  equal(normalizeExplicitLinkDestination("#section"), "#section", "文内锚点");
  equal(normalizeExplicitLinkDestination("javascript:alert(1)"), null, "危险协议");
  equal(explicitLinkSyntax.exec("[GFM](github.com)")?.[1], "GFM", "标签");
  equal(explicitLinkSyntax.exec("[GFM](github.com)")?.[2], "github.com", "地址");
  equal(explicitLinkSyntax.exec("[GFM]()")?.[2], "", "空地址");
});

testCase("browser opening qualifies bare hosts without changing markdown", () => {
  equal(NormalizeBrowserUrl("github.com"), "https://github.com", "bare host");
  equal(
    NormalizeBrowserUrl("github.com/nota-md/Nota?tab=readme"),
    "https://github.com/nota-md/Nota?tab=readme",
    "bare host with path",
  );
  equal(NormalizeBrowserUrl("//github.com"), "https://github.com", "protocol-relative URL");
  equal(NormalizeBrowserUrl("mailto:hi@nota.app"), "mailto:hi@nota.app", "mailto");
  equal(NormalizeBrowserUrl("tel:+8613800000000"), "tel:+8613800000000", "tel");
  equal(NormalizeBrowserUrl("docs/readme.md"), null, "relative document path");
  equal(NormalizeBrowserUrl("#section"), null, "internal anchor");
});

testCase("输入显式链接时原样保留合法目标", () => {
  equal(
    validateExplicitLinkDestination("github.com"),
    "github.com",
    "bare domain remains unchanged",
  );
  equal(
    validateExplicitLinkDestination("https://github.com"),
    "https://github.com",
    "complete URL",
  );
  equal(validateExplicitLinkDestination("#section"), "#section", "anchor");
  equal(validateExplicitLinkDestination("./docs/a.md"), "./docs/a.md", "relative");
  equal(
    validateExplicitLinkDestination("javascript:alert(1)"),
    null,
    "dangerous destination",
  );
});

testCase("GFM link parser accepts every syntactically valid destination", () => {
  equal(parseExplicitLinkMarkdown("[github](.com)")?.href, ".com", ".com");
  equal(
    parseExplicitLinkMarkdown("[github](github.com)")?.href,
    "github.com",
    "bare domain",
  );
  equal(parseExplicitLinkMarkdown("[github]()")?.href, "", "empty");
  equal(
    parseExplicitLinkMarkdown('[github](.com "Title")')?.title,
    "Title",
    "title",
  );
  equal(
    parseExplicitLinkMarkdown(
      "[wiki](https://en.wikipedia.org/wiki/A_(b))",
    )?.href,
    "https://en.wikipedia.org/wiki/A_(b)",
    "balanced parentheses",
  );
});

testCase("空地址链接在光标离开后保留为空 href 链接", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
  const source = "[github]() tail";
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [schema.text(source)]),
  ]);
  const outside = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, 1 + source.length),
  });
  const drafts = explicitLinkDrafts(outside);
  equal(drafts.length, 1, "empty link draft count");
  equal(drafts[0]?.from, 1, "draft start");
  equal(drafts[0]?.to, 11, "draft end");
  const transaction = commitExplicitLinkDrafts(outside);
  equal(transaction !== null, true, "outside caret should commit the draft");
  equal(transaction!.doc.textContent, "github tail", "source text was not collapsed");
  const link = transaction!.doc.firstChild!.firstChild!;
  equal(link.text, "github", "link label");
  equal(String(link.marks[0]?.attrs.href), "", "empty href");

  const inside = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, 3),
  });
  equal(
    commitExplicitLinkDrafts(inside),
    null,
    "a caret inside the source converted the link too early",
  );
});

testCase("explicit link drafts distinguish label and destination ranges", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
  const source = "[github.com](github.com)";
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [schema.text(source)]),
  ]);
  const state = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, 3),
  });
  const draft = explicitLinkDrafts(state)[0];
  equal(draft?.labelFrom, 2, "label start");
  equal(draft?.labelTo, 12, "label end");
  equal(draft?.hrefFrom, 14, "destination start");
  equal(draft?.hrefTo, 24, "destination end");
});

/* ── 三、切尾标点 ───────────────────────────────────────────────────── */

group("三、切尾标点");

testCase("句读一律切下来", () => {
  equal(splitTailPunctuation("https://a.com.").url, "https://a.com", "句号");
  equal(splitTailPunctuation("https://a.com.").tailPart, ".", "句号留在尾巴上");
  equal(splitTailPunctuation("https://a.com,").url, "https://a.com", "逗号");
  equal(splitTailPunctuation("https://a.com!?").url, "https://a.com", "连着两颗");
});

testCase("⚠️ 右括号数着切（维基那种地址要保住）", () => {
  // `https://en.wikipedia.org/wiki/A_(b)` 必须以 `)` 结尾。
  equal(splitTailPunctuation("https://en.wikipedia.org/wiki/A_(b)").url, "https://en.wikipedia.org/wiki/A_(b)", "配平的括号保住");
  // ⚠️ 注意这里喂进去的是 `https://a.com)` 而**不是** `(https://a.com)`：
  // 真实那一路里，前导那颗 `(` 是**被正则的前缀吃掉的**（`m[1]` 只含网址本体），
  // 所以 `切尾标点` 看到的从来就是右边这一半。
  equal(splitTailPunctuation("https://a.com)").url, "https://a.com", "外层那颗切掉");
  equal(splitTailPunctuation("https://a.com)").tailPart, ")", "尾巴");
});

testCase("配平的反例：左边多就保住、右边多就切", () => {
  equal(splitTailPunctuation("https://a.com))").url, "https://a.com", "右括号多：连着切两颗");
  equal(splitTailPunctuation("https://a.com/(x)").url, "https://a.com/(x)", "配平：保住");
  equal(splitTailPunctuation("https://a.com)").url, "https://a.com", "右括号多一颗：切");
});

testCase("中文的右引号 / 书名号那一族同样数着切", () => {
  equal(splitTailPunctuation("https://a.com」").url, "https://a.com", "右角括号");
  equal(splitTailPunctuation("https://a.com”").url, "https://a.com", "右弯引号");
});

testCase("中文句读与 Markdown 收尾符号留在链接外", () => {
  equal(splitTailPunctuation("https://a.com，").url, "https://a.com", "中文逗号");
  equal(splitTailPunctuation("https://a.com。").url, "https://a.com", "中文句号");
  equal(splitTailPunctuation("hi@nota.app！").url, "hi@nota.app", "邮箱后的中文叹号");
  equal(splitTailPunctuation("https://a.com_").url, "https://a.com", "下划线标记");
});

testCase("没有尾巴时给空串", () => {
  equal(splitTailPunctuation("https://a.com").tailPart, "", "干净");
  equal(splitTailPunctuation("https://a.com").url, "https://a.com", "网址");
});

testCase("⚠️ 全是标点时网址成空串（调用方自己判）", () => {
  // ⚠️ 这里**不替调用方兜底**：留空串出去，让 `正规化网址` 去落空。
  equal(splitTailPunctuation("...").url, "", "三颗点");
});

/* ── 四、裸URL正则：该认的认 ───────────────────────────────────────── */

group("四、`裸URL正则`（打到词尾那一下的匹配式）");

/**
 * 把"敲下触发键之后的那一行"喂给 {@link 裸URL正则}，再按**输入规则那份算法**
 * 算出网址本体的区间，用切片验回来。
 *
 * ⚠️ 这一段是**本文件最有用的一条断言**：`prosemirror-inputrules` 是拿
 * `始 = 光标 - match[0].length` 反推的，所以区间算错了不报错，只是**包歪**
 *（最典型的是把 URL 前面那颗空格也包进链接里）。
 *
 * @returns 网址本体在原文里的样子；没匹配给 `null`。
 */
function matchRange(fullText: string): string | null {
  const m = bareURLCorrectRule.exec(fullText);
  if (!m) return null;
  const original = m[1]!;
  const prefixLength = m[0].length - original.length - 1;
  const cursor = fullText.length;
  const start6 = cursor - m[0].length + prefixLength;
  const end3 = cursor - 1;
  return fullText.slice(start6, end3);
}

testCase("行首：`https://a.com ` 认", () => {
  equal(matchRange("https://a.com "), "https://a.com", "行首");
});

testCase("字后面：`见 https://a.com ` 认，且**不带上那颗空格**", () => {
  // ⚠️ 这一条正是"包歪"那个毛病的探针。
  equal(matchRange("见 https://a.com "), "https://a.com", "空格后");
});

testCase("左括号后面认", () => {
  equal(matchRange("(https://a.com "), "https://a.com", "左括号");
  equal(matchRange("「https://a.com "), "https://a.com", "中文左角括号");
});

testCase("`www.` 开头的认", () => {
  equal(matchRange("www.nota.app "), "www.nota.app", "www");
});

testCase("邮箱与 mailto 在词尾成链", () => {
  equal(matchRange("hi@nota.app "), "hi@nota.app", "email");
  equal(matchRange("mailto:hi@nota.app "), "mailto:hi@nota.app", "mailto");
});

testCase("制表符也能当触发字符", () => {
  equal(matchRange("https://a.com\t"), "https://a.com", "tab");
});

testCase("⚠️ 地址里的标点**照收**（切尾标点是后面那一步的事）", () => {
  // ⚠️ 正则**不做**切尾标点：两步分开才是"匹配逻辑只有一份"那条规矩的落点。
  equal(matchRange("https://a.com/b. "), "https://a.com/b.", "带句号");
 equal(matchRange("https://a.com/(x) "), "https://a.com/(x)", "带括号");
});

/* ── 五、裸URL正则：不该认的不认 ───────────────────────────────────── */

group("五、`裸URL正则` 的否决");

testCase("⚠️ 没敲触发键（末尾不是空格 / 制表符）就不匹配", () => {
  // 用户还在打，还没打完。
  equal(bareURLCorrectRule.test("https://a.com"), false, "行尾");
  equal(bareURLCorrectRule.test("https://a.com/b"), false, "打了一半");
});

testCase("⚠️ 前面紧挨着字母或数字的不认（`xhttps://a.com `）", () => {
  // ⚠️ 收尾里没有词边界，靠的是前缀那一支：前面必须是行首 / 空白 / 左括号族。
  equal(bareURLCorrectRule.test("xhttps://a.com "), false, "字母后");
  equal(bareURLCorrectRule.test("1https://a.com "), false, "数字后");
});

testCase("⚠️ 反引号与尖括号收尾：不认（实际地址里它们必须转义）", () => {
  equal(bareURLCorrectRule.test("见 `<https://a.com>`"), false, "尖括号那一串");
});

testCase("中文正文里夹一条网址：认（前缀是空白）", () => {
  equal(matchRange("地址是 https://a.com "), "https://a.com", "中文夹网址");
});

/* ── 五½、Enter 边界 ─────────────────────────────────────────────────── */

group("五½、Enter 边界");

testCase("行尾链接与邮箱能在光标前识别", () => {
  equal(findLinkBeforeCursor("见 https://a.com")?.href, "https://a.com", "url");
  equal(findLinkBeforeCursor("联系 hi@nota.app")?.href, "mailto:hi@nota.app", "email");
  equal(findLinkBeforeCursor("(https://a.com)")?.tail, ")", "closing punctuation");
});

testCase("行尾标点与裸域名不会被 Enter 误识别", () => {
  equal(findLinkBeforeCursor("https://a.com。")?.href, "https://a.com", "Chinese period");
  equal(findLinkBeforeCursor("README.md"), null, "bare filename");
  equal(findLinkBeforeCursor("https://a.com next"), null, "following text");
});

/* ── 六、装配 ───────────────────────────────────────────────────────── */

group("六、装配");

testCase("自动链接开关控制输入规则", () => {
  equal(selfActionLinkInput().length, 1, "条数");
  equal(selfActionLinkInput(false).length, 0, "disabled");
});

testCase("链接标记在 schema 层不向后包容（保留原有规格）", () => {
  const attrs = { href: {} };
  const next = linkBoundaryMarkSpec({ attrs, inclusive: true });
  equal(next.inclusive, false, "链接尾部不再吸收后输入字符");
  equal(next.attrs, attrs, "原有属性表原样保留");
});

testCase("真插件注册后，link spec 仍保留 Markdown 转换并关闭尾部包容", () => {
  const context = new Ctx(new Container(), {} as never);
  linkBoundarySpec.ctx(context);
  const spec = context.get(linkBoundarySpec.key)(context);
  equal(spec.inclusive, false, "尾部包容");
  equal(spec.toMarkdown !== undefined, true, "toMarkdown 没有丢");
  equal(spec.parseMarkdown !== undefined, true, "parseMarkdown 没有丢");
});

testCase("自动配对已插入右括号时，输入的 `)` 仍能完成显式链接", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
  const source = "[gfm](https://github.com)";
  const paragraph = schema.node("paragraph", null, [schema.text(source)]);
  const doc = schema.node("doc", null, [paragraph]);
  const caret = 1 + source.length - 1;
  const state = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, caret),
  });
  const transaction = explicitLinkAtClosingParenthesis(state, caret);
  equal(transaction !== null, true, "该完成链接");
  const label = transaction!.doc.firstChild!.firstChild!;
  equal(label.text, "gfm", "显示文字");
  equal(transaction!.doc.textContent, "gfm", "链接源码完整替换");
  equal(String(label.marks[0]?.attrs.href), "https://github.com", "地址");
  equal(transaction!.selection.from, 4, "光标落在链接后的正文边界");
  equal(
    transaction!.getMeta(explicitLinkCompletedKey),
    true,
    "the completed link was not marked for its initial display state",
  );
});

testCase("bare-domain explicit link keeps its destination unchanged", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
  const source = "[github.com](github.com)";
  const paragraph = schema.node("paragraph", null, [schema.text(source)]);
  const doc = schema.node("doc", null, [paragraph]);
  const caret = 1 + source.length - 1;
  const state = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, caret),
  });
  const transaction = explicitLinkAtClosingParenthesis(state, caret);
  equal(transaction !== null, true, "valid GFM link was not recognized");
  equal(transaction!.doc.textContent, "github.com", "label changed");
  equal(
    transaction!.doc.firstChild?.firstChild?.marks[0]?.attrs.href,
    "github.com",
    "destination was rewritten",
  );
});

testCase("explicit links keep preceding text in place when the closer was auto-paired", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
  const source = "int main[gfm](https://github.com)";
  const paragraph = schema.node("paragraph", null, [schema.text(source)]);
  const doc = schema.node("doc", null, [paragraph]);
  const caret = 1 + source.length - 1;
  const state = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, caret),
  });
  const transaction = explicitLinkAtClosingParenthesis(state, caret);
  equal(transaction !== null, true, "the link was not recognized");
  equal(transaction!.doc.textContent, "int maingfm", "preceding text moved or was absorbed");
  const children = transaction!.doc.firstChild!;
  equal(children.child(0).text, "int main", "prefix text");
  equal(children.child(1).text, "gfm", "link label");
  equal(String(children.child(1).marks[0]?.attrs.href), "https://github.com", "normalized href");
  equal(transaction!.selection.from, 12, "caret stays after the completed link");
});

testCase("普通手工输入 `)` 时由文本输入口直接完成显式链接", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
  const source = "[gfm](https://github.com";
  const paragraph = schema.node("paragraph", null, [schema.text(source)]);
  const doc = schema.node("doc", null, [paragraph]);
  const caret = 1 + source.length;
  const state = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, caret),
  });
  const transaction = explicitLinkAtTypedParenthesis(state, caret, ")");
  equal(transaction !== null, true, "该完成链接");
  const label = transaction!.doc.firstChild!.firstChild!;
  equal(label.text, "gfm", "显示文字");
  equal(transaction!.doc.textContent, "gfm", "链接源码完整替换");
  equal(String(label.marks[0]?.attrs.href), "https://github.com", "地址");
  equal(transaction!.selection.from, 4, "光标落在链接后的正文边界");

  const next = state.apply(transaction!).tr.insertText("X", 4);
  equal(next.doc.textContent, "gfmX", "后续字符留在链接标签后面");
  equal(next.doc.firstChild!.childCount, 2, "后续字符是独立正文节点");
});

testCase("文档变化后的兜底：光标前的完整链接语法也直接提交", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
  const source = "[gfm](https://github.com)";
  const paragraph = schema.node("paragraph", null, [schema.text(source)]);
  const doc = schema.node("doc", null, [paragraph]);
  const caret = 1 + source.length;
  const state = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, caret),
  });
  const transaction = explicitLinkAtCursor(state, caret);
  equal(transaction !== null, true, "该完成链接");
  const label = transaction!.doc.firstChild!.firstChild!;
  equal(label.text, "gfm", "显示文字");
  equal(String(label.marks[0]?.attrs.href), "https://github.com", "地址");
});

testCase("typing a space commits a complete explicit link and preserves the space", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
  const source = "int main[gfm](https://github.com) ";
  const paragraph = schema.node("paragraph", null, [schema.text(source)]);
  const doc = schema.node("doc", null, [paragraph]);
  const state = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, 1 + source.length),
  });
  const transaction = explicitLinkAtTrailingWhitespace(state, 1 + source.length);
  equal(transaction !== null, true, "the link was not recognized");
  equal(transaction!.doc.textContent, "int maingfm ", "prefix or trailing space changed");
  equal(transaction!.selection.from, 13, "caret stays after the trailing space");
});

testCase("an auto-inserted closing parenthesis commits a complete destination", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
  const complete = "[gfm](https://github.com)";
  const completeDoc = schema.node("doc", null, [
    schema.node("paragraph", null, [schema.text(complete)]),
  ]);
  const completeCaret = 1 + complete.length - 1;
  const completeState = EditorState.create({
    schema,
    doc: completeDoc,
    selection: TextSelection.create(completeDoc, completeCaret),
  });
  const transaction = explicitLinkAtAutoClosedParenthesis(
    completeState,
    completeCaret,
  );
  equal(transaction !== null, true, "complete destination was not recognized");
  equal(transaction!.doc.textContent, "gfm", "link replacement changed its label");
  equal(
    transaction!.doc.firstChild?.firstChild?.marks[0]?.attrs.href,
    "https://github.com",
    "explicit destination changed",
  );

  const incomplete = "[gfm](github.c)";
  const incompleteDoc = schema.node("doc", null, [
    schema.node("paragraph", null, [schema.text(incomplete)]),
  ]);
  const incompleteCaret = 1 + incomplete.length - 1;
  const incompleteState = EditorState.create({
    schema,
    doc: incompleteDoc,
    selection: TextSelection.create(incompleteDoc, incompleteCaret),
  });
  const incompleteTransaction = explicitLinkAtAutoClosedParenthesis(
    incompleteState,
    incompleteCaret,
  );
  equal(incompleteTransaction !== null, true, "valid GFM destination was rejected");
  equal(
    incompleteTransaction!.doc.firstChild?.firstChild?.marks[0]?.attrs.href,
    "github.c",
    "GFM destination was rewritten",
  );
});

testCase("link source nodes are not treated as freshly typed explicit links", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
      notaLinkSource: {
        content: "text*",
        group: "inline",
        inline: true,
        marks: "",
        code: true,
      },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
  const source = "[gfm](https://github.com)";
  const linkSource = schema.nodes.notaLinkSource!.create(
    null,
    schema.text(source),
  );
  const paragraph = schema.node("paragraph", null, [
    linkSource,
    schema.text("tail"),
  ]);
  const doc = schema.node("doc", null, [paragraph]);
  const caret = 1 + linkSource.nodeSize;
  const state = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, caret),
  });
  equal(
    explicitLinkAtCursor(state, caret),
    null,
    "the editable source must not be collapsed back into a link",
  );
});

testCase("link source stays active only while the selection is inside it", () => {
  equal(linkSourceContainsSelection(10, 30, 11, 11), true, "start inside");
  equal(linkSourceContainsSelection(10, 30, 38, 38), true, "end inside");
  equal(linkSourceContainsSelection(10, 30, 10, 10), false, "before node");
  equal(linkSourceContainsSelection(10, 30, 40, 40), true, "node tail");
  equal(linkSourceContainsSelection(10, 30, 9, 41), false, "spanning node");
});

testCase("an incomplete link source is marked as invalid", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
      notaLinkSource: {
        content: "text*",
        group: "inline",
        inline: true,
        marks: "",
        code: true,
        attrs: {
          href: { default: "" },
          title: { default: "" },
          label: { default: "" },
        },
      },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
  const source = schema.nodes.notaLinkSource!.create(
    { href: "x", title: "", label: "github" },
    schema.text("[github"),
  );
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [source]),
  ]);
  const state = EditorState.create({ schema, doc });
  const decorations = linkSourceDecorations(state).find();
  equal(decorations.length, 1, "invalid source decoration count");
  const found = decorations
    .some(
      (decoration) =>
        (
          decoration.type as unknown as {
            attrs?: Record<string, string | null>;
          }
        ).attrs?.class === "nota-link-source-invalid",
    );
  equal(found, true, "invalid source class");
});

testCase("collapsed source text does not re-reveal at the link's trailing boundary", () => {
  const run = {
    from: 1,
    to: 4,
    link: {} as never,
  };
  equal(caretRevealsLink(run, 1), true, "link start");
  equal(caretRevealsLink(run, 3), true, "last label character");
  equal(caretRevealsLink(run, 4), false, "after the link");
});

testCase("自动预插的闭括号不算完成，不能把输入中的 `(g)` 提前变成链接", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
  const source = "[github.com](https://github.com)";
  const paragraph = schema.node("paragraph", null, [schema.text(source)]);
  const doc = schema.node("doc", null, [paragraph]);
  const caret = 1 + source.length - 1;
  const state = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, caret),
  });
  equal(explicitLinkAtCursor(state, caret), null, "光标仍在自动预插的闭括号之前");
  equal(
    explicitLinkAtClosingParenthesis(state, caret) !== null,
    true,
    "用户真正敲下这个 `)` 时仍可提交",
  );
});

testCase("自动闭括号补全不在完整链接尾部时不误转换", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, [schema.text("plain (text)")]),
  ]);
  const state = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, 11),
  });
  equal(explicitLinkAtClosingParenthesis(state, 11), null, "普通括号");
});

group("六、混合纯文本粘贴自动识别链接");

function pasteSchema() {
  return new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { content: "inline*", group: "block" },
      text: { group: "inline" },
    },
    marks: {
      link: { attrs: { href: {} }, inclusive: false },
    },
  });
}

function pastedLinks(doc: import("@milkdown/kit/prose/model").Node): string[] {
  const links: string[] = [];
  doc.descendants((node) => {
    if (!node.isText) return true;
    const link = node.marks.find((mark) => mark.type.name === "link");
    if (link) links.push(`${node.text}=${String(link.attrs.href)}`);
    return true;
  });
  return links;
}

testCase("mixed prose keeps its visible text and linkifies every URL/email", () => {
  const schema = pasteSchema();
  const doc = schema.node("doc", null, [schema.node("paragraph")]);
  const state = EditorState.create({ schema, doc, selection: TextSelection.create(doc, 1) });
  const pasted = "See https://a.com/x, mail me@example.com, or www.b.dev. Done";
  const transaction = linkifiedPastedTextTransaction(state, pasted);
  equal(transaction !== null, true, "mixed paste was not recognized");
  equal(transaction!.doc.textContent, pasted, "visible text changed");
  equal(
    JSON.stringify(pastedLinks(transaction!.doc)),
    JSON.stringify([
      "https://a.com/x=https://a.com/x",
      "me@example.com=mailto:me@example.com",
      "www.b.dev=https://www.b.dev",
    ]),
    "link marks",
  );
});

testCase("selected text is replaced by the pasted prose, not wrapped as one link", () => {
  const schema = pasteSchema();
  const doc = schema.node("doc", null, [schema.node("paragraph", null, [schema.text("old text")])]);
  const state = EditorState.create({
    schema,
    doc,
    selection: TextSelection.create(doc, 1, 1 + "old text".length),
  });
  const transaction = linkifiedPastedTextTransaction(state, "new https://a.com");
  equal(transaction?.doc.textContent, "new https://a.com", "selection was not replaced");
  equal(pastedLinks(transaction!.doc)[0], "https://a.com=https://a.com", "URL inside paste was not linked");
});

testCase("plain pasted prose without links is left to the normal paste path", () => {
  const schema = pasteSchema();
  const doc = schema.node("doc", null, [schema.node("paragraph")]);
  const state = EditorState.create({ schema, doc, selection: TextSelection.create(doc, 1) });
  equal(linkifiedPastedTextTransaction(state, "README.md and node.js"), null, "bare filenames became links");
});

/* ── 收尾 ─────────────────────────────────────────────────────────────── */

console.log(`\n${"─".repeat(64)}`);
console.log(`通过 ${pass} 条，失败 ${fail} 条`);
if (fail) {
  console.log(`失败的：\n  - ${failed.join("\n  - ")}`);
  process.exitCode = 1;
}
