/**
 * `node_modules/@nota-md/core/src/editor/html-block-view.ts` 的纯判据。
 *
 * 本仓没有 jsdom，所以这里不伪造一次 DOMPurify 渲染。这里钉住的是两件能在
 * Node 里精确验证、也最容易在维护白名单时改坏的事：
 *
 * 1. GitHub README 常用标签与属性仍被允许，脚本/表单/内联样式仍被拒绝；
 * 2. URL 第二道闸门对相对地址、HTTP(S)、mailto/tel 与危险协议的口径。
 *
 * 真实 DOM 中的净化与图片显示由应用窗口回归验证。
 */

import {
  hTMLCleanConvertConfigurePlace,
  allowedHtmlAttributes,
  allowedHtmlTags,
  isSafeHtmlUrl,
} from "@nota-md/core/editor/html-block-view";
import { Schema } from "@milkdown/kit/prose/model";
import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import { readFileSync } from "node:fs";

let passed = 0;
let failure = 0;
const failureList: string[] = [];
let currentGroup = "";

function group(name: string): void {
  currentGroup = name;
  console.log(`\n── ${name} ${"─".repeat(Math.max(0, 56 - name.length))}`);
}

function testCase(name: string, body: () => void): void {
  try {
    body();
    passed++;
    console.log(`  ✔ ${name}`);
  } catch (e) {
    failure++;
    failureList.push(`${currentGroup} / ${name}`);
    console.log(`  ✘ ${name}\n      ${(e as Error).message.split("\n").join("\n      ")}`);
  }
}

function equal<T>(actual2: T, period: T, description = ""): void {
  const a = JSON.stringify(actual2);
  const b = JSON.stringify(period);
  if (a !== b) throw new Error(`${description}\n      实际：${a}\n      期望：${b}`);
}

function assertValue(value: unknown, description: string): asserts value {
  if (!value) throw new Error(description);
}

group("一、白名单");

testCase("README 的居中块、标题、图片、链接与徽章结构都能渲染", () => {
  for (const label of ["p", "h1", "a", "img", "div", "span", "br", "table"]) {
    equal(allowedHtmlTags.includes(label as never), true, `缺少 ${label}`);
  }
  for (const attribute of ["align", "src", "href", "alt", "width", "height", "title"]) {
    equal(allowedHtmlAttributes.includes(attribute as never), true, `缺少 ${attribute}`);
  }
});

testCase("扩展内联标签与语言标注属性可以渲染", () => {
  for (const label of [
    "bdo",
    "cite",
    "dfn",
    "rp",
    "rt",
    "ruby",
    "strike",
    "time",
    "tt",
    "wbr",
  ]) {
    equal(allowedHtmlTags.includes(label as never), true, `缺少 ${label}`);
  }
  for (const attribute of ["dir", "datetime"]) {
    equal(allowedHtmlAttributes.includes(attribute as never), true, `缺少 ${attribute}`);
  }
});

testCase("脚本、iframe、表单、SVG 与内联样式不在白名单", () => {
  for (const label of ["script", "iframe", "object", "embed", "form", "svg", "style"]) {
    equal(allowedHtmlTags.includes(label as never), false, `不应允许 ${label}`);
    equal(hTMLCleanConvertConfigurePlace.FORBID_TAGS.includes(label as never), true, `应显式禁止 ${label}`);
  }
  for (const attribute of ["style", "class", "id", "srcdoc"]) {
    equal(allowedHtmlAttributes.includes(attribute as never), false, `不应允许 ${attribute}`);
    equal(hTMLCleanConvertConfigurePlace.FORBID_ATTR.includes(attribute as never), true, `应显式禁止 ${attribute}`);
  }
});

group("二、地址");

testCase("HTTP(S)、相对路径、片段与协议相对地址", () => {
  for (const address of [
    "https://img.shields.io/badge/Nota-0.9.0-blue",
    "http://example.com/a.png",
    "assets/a.png",
    "./assets/a.png",
    "../assets/a.png",
    "/assets/a.png",
    "#usage",
    "//example.com/a.png",
  ]) {
    equal(isSafeHtmlUrl(address, "src"), true, address);
  }
});

testCase("mailto / tel 只用于链接，asset / file 只用于图片", () => {
  equal(isSafeHtmlUrl("mailto:a@example.com", "href"), true, "mailto");
  equal(isSafeHtmlUrl("tel:+10000000000", "href"), true, "tel");
  equal(isSafeHtmlUrl("mailto:a@example.com", "src"), false, "mailto 不能作图片");
  equal(isSafeHtmlUrl("asset://localhost/a.png", "src"), true, "asset 图片");
  equal(isSafeHtmlUrl("file:///home/a.png", "src"), true, "本地图片交给宿主读取");
  equal(isSafeHtmlUrl("file:///home/a.png", "href"), false, "链接不保留 file:");
});

testCase("脚本、内联数据与模糊协议全部拒绝", () => {
  for (const address of [
    "javascript:alert(1)",
    "java\tscript:alert(1)",
    "vbscript:msgbox(1)",
    "data:text/html,<script>alert(1)</script>",
    "blob:https://example.com/id",
    "unknown-protocol:value",
  ]) {
    equal(isSafeHtmlUrl(address, "href"), false, address);
    equal(isSafeHtmlUrl(address, "src"), false, address);
  }
});

testCase("Windows 本地图片路径可以交给宿主读取", () => {
  equal(isSafeHtmlUrl("C:\\图\\nota.png", "src"), true, "盘符路径");
  equal(isSafeHtmlUrl("\\\\server\\share\\nota.png", "src"), true, "UNC 路径");
  equal(isSafeHtmlUrl("C:\\图\\nota.png", "href"), false, "路径不能变成链接");
});

testCase("整块渲染区域进入编辑，右上角使用统一源码标签", () => {
  const source = readFileSync("node_modules/@nota-md/core/src/editor/html-block-view.ts", "utf8");
  const css = readFileSync("node_modules/@nota-md/core/src/styles/editor-inline.css", "utf8");
  assertValue(source.includes("if (!sourceMode) setSourceMode(true)"), "渲染区域没有整块编辑入口");
  assertValue(source.includes('splitReplace.title = open2 ? t("Finish editing")'), "编辑态按钮不是结束编辑");
  assertValue(
      source.includes("root.contains(document.activeElement)) return") &&
      source.includes("if (sourceMode) setSourceMode(false)"),
    "焦点离开整块后没有自动结束编辑",
  );
  assertValue(
    /\.nota-block-kind::after\s*\{[^}]*content:\s*"<\/>"/s.test(css),
    "HTML 与 LaTeX 没有共用 `</>` 标签字形",
  );
  assertValue(source.includes('nota-html-source-toggle nota-block-kind'), "HTML 标签没有接入统一样式");
  assertValue(
    source.includes(
      'nota-html-source md-fences ty-contain-cm nota-source-surface',
    ),
    "HTML 编辑框没有复用代码/LaTeX 源码外壳",
  );
  assertValue(
    /\.nota-html-source-mode \.nota-html-source\s*\{[^}]*display:\s*block;/s.test(
      css,
    ),
    "HTML 源码框仍使用 HTML 专用的居中容器",
  );
  assertValue(
    !/\.nota-html-source\s*\{[^}]*min-height:\s*5\.5em;/s.test(css),
    "HTML 源码框仍保留比代码块更高的小框最小高度",
  );
});

testCase("HTML 标签和边框只在悬停或块内获得焦点时出现", () => {
  const css = readFileSync("node_modules/@nota-md/core/src/styles/editor-inline.css", "utf8");
  assertValue(
    /\.nota-html-block\s*\{[^}]*outline:\s*1px solid transparent;/s.test(css),
    "HTML 块没有预留透明边框",
  );
  assertValue(
    /\.nota-html-block:hover,\s*\.editor-mount \.ProseMirror\) \.nota-html-block:focus-within\s*\{[^}]*outline-color:\s*var\(--border\)/s.test(
      css,
    ) ||
      /\.nota-html-block:hover,[\s\S]*?\.nota-html-block:focus-within\s*\{[^}]*outline-color:\s*var\(--border\)/s.test(
        css,
      ),
    "悬停或块内聚焦时没有显示边框",
  );
  assertValue(
    /\.nota-html-block:hover,[\s\S]*?\.nota-html-block:focus-within\s*\{[^}]*background:\s*color-mix/s.test(
      css,
    ),
    "HTML 悬停时没有显示灰底",
  );
  assertValue(
    !/\.nota-html-block\.ProseMirror-selectednode \.nota-html-source-toggle/.test(css),
    "整块选中后仍会脱离鼠标悬停显示 HTML 标签",
  );
});

testCase("HTML 渲染块在启动与拖动时都不会产生原生蓝色选区", () => {
  const css = readFileSync("node_modules/@nota-md/core/src/styles/editor-inline.css", "utf8");
  const view = readFileSync("node_modules/@nota-md/core/src/editor/html-block-view.ts", "utf8");
  const create = readFileSync("node_modules/@nota-md/core/src/editor/create.ts", "utf8");
  assertValue(
    /\.nota-html-render\s*\{[^}]*user-select:\s*none;[^}]*\}?/s.test(css) &&
      css.includes("-webkit-user-select: none"),
    "HTML 渲染区仍允许浏览器生成原生选区",
  );
  assertValue(
    /\.nota-html-render\s*\{[^}]*cursor:\s*default;/s.test(css),
    "HTML 渲染区仍显示文本 I-beam 光标",
  );
  assertValue(
    /\.nota-html-source\s*\{[\s\S]*?user-select:\s*text;/s.test(css),
    "源码编辑框没有恢复文本选择",
  );
  assertValue(
    /\.nota-html-block\.ProseMirror-selectednode[\s\S]*?outline-color:\s*transparent/s.test(
      css,
    ),
    "程序化 NodeSelection 仍会显示轮廓",
  );
  assertValue(
    view.includes('show.addEventListener("mousedown"') &&
      view.includes("event.preventDefault();") &&
      view.includes("if (!sourceMode) setSourceMode(true);"),
    "渲染区鼠标按下时没有阻断选区并进入源码编辑",
  );
  assertValue(
    view.includes("if (event.button !== 0) return;") &&
      view.includes("if (event.button === 0) event.preventDefault();"),
    "HTML 块没有区分左右键",
  );
  assertValue(
    create.includes("const openingSelection = () =>") &&
      create.includes("TextSelection.between(doc.resolve(0), doc.resolve(0))") &&
      !/state\.tr\.setSelection\(\s*TextSelection\.atStart/.test(
        create.slice(create.indexOf("const cursorToOpenHead"), create.indexOf("return {")),
      ),
    "启动落点仍可能退化为 HTML 原子块的 NodeSelection",
  );
});

testCase("HTML 源码里的 align 不被文档主题的普通标签对齐覆盖", () => {
  const css = readFileSync("node_modules/@nota-md/core/src/styles/editor-inline.css", "utf8");
  assertValue(
    /\.nota-html-render \[align="center"\][\s\S]*?text-align:\s*center\s*!important/s.test(css),
    "显式居中的 HTML 块仍会被文档主题压成左对齐",
  );
  assertValue(
    /\.nota-html-render \[align="right"\][\s\S]*?text-align:\s*right\s*!important/s.test(css),
    "显式右对齐的 HTML 块没有保留作者意图",
  );
  assertValue(
    /\.nota-html-render \[align="justify"\][\s\S]*?text-align:\s*justify\s*!important/s.test(css),
    "显式两端对齐的 HTML 块没有保留作者意图",
  );
  assertValue(
    /\.nota-html-render center > :is\(p, h1, h2, h3, h4, h5, h6, div\)[\s\S]*?text-align:\s*inherit\s*!important/s.test(css),
    "`<center>` 内的块仍会被主题的 `p` 左对齐规则拆散",
  );
});

testCase("文档以 HTML 原子块开头时，打开位置会越过它落到文本节点", () => {
  const schema = new Schema({
    nodes: {
      text: { group: "inline" },
      paragraph: { group: "block", content: "inline*" },
      html: { group: "block", atom: true, selectable: true },
      doc: { content: "block+" },
    },
  });
  const doc = schema.node("doc", null, [
    schema.node("html", { value: "<p>badge</p>" }),
    schema.node("paragraph", null, [schema.text("正文")]),
  ]);
  const oldOpening = TextSelection.atStart(doc);
  const opening = TextSelection.between(doc.resolve(0), doc.resolve(0));
  assertValue(
    oldOpening instanceof NodeSelection,
    "前置条件不成立：atStart 没有复现 HTML 原子块整块选中",
  );
  assertValue(opening instanceof TextSelection, "打开位置仍停在 HTML 原子块上");
  equal(opening.from, 2, "打开位置没有落到第一个文本节点");
});

testCase("HTML 链接与 Markdown 链接共用同一条点击规则", () => {
  const view = readFileSync("node_modules/@nota-md/core/src/editor/html-block-view.ts", "utf8");
  const links = readFileSync("src/ui/useLinkClick.ts", "utf8");
  assertValue(
    view.includes('target.closest("a[href]") && (event.ctrlKey || event.metaKey)'),
    "HTML 块没有让 Ctrl/Cmd 点击继续传给链接分流",
  );
  assertValue(
    links.includes('element?.closest(\'[data-type="html-block"]\')'),
    "链接分流没有识别 HTML 块",
  );
  assertValue(
    links.includes("if (!e.ctrlKey && !e.metaKey) return;"),
    "普通点击仍会直接打开 HTML 链接",
  );
  assertValue(links.includes("openRawHtmlLink(chain.href"), "HTML 链接没有进入打开流程");
  assertValue(
    links.includes("const browserUrl = NormalizeBrowserUrl(address)") &&
      links.includes("openUrl(browserUrl)"),
    "外部链接没有先规范化再交给系统浏览器",
  );
  assertValue(links.includes("openDocument(localPath)"), "相对链接没有交给文档打开流程");
});

testCase("HTML 远程图片加载后缓存为 data URL，返回文档时复用", () => {
  const view = readFileSync("node_modules/@nota-md/core/src/editor/html-block-view.ts", "utf8");
  assertValue(view.includes("remoteHtmlImages"), "没有远程图片缓存");
  assertValue(view.includes('cache: "force-cache"'), "缓存请求没有复用已加载资源");
  assertValue(view.includes("reader.readAsDataURL(blob)"), "已加载图片没有转成 data URL");
  assertValue(view.includes("restoreRemoteHtmlImages(fragment)"), "渲染 HTML 前没有恢复缓存图片");
  assertValue(view.includes('image.setAttribute("src", cached)'), "没有用缓存资源替换远程地址");
});

console.log(`\n${"─".repeat(64)}`);
if (failure) {
  console.log(`通过 ${passed} 条，失败 ${failure} 条：`);
  for (const name of failureList) console.log(`  · ${name}`);
  process.exit(1);
}
console.log(`通过 ${passed} 条，失败 0 条`);
