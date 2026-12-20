/**
 * `node_modules/@nota-md/core/src/editor/video-view.ts`（图片语法指向视频时画成播放器）的**可运行**测试集。
 * 2026-09-28 写，与那个文件同批落地。
 *
 * # 跑法
 *
 * ```sh
 * npx esbuild tests/video-view.test.ts --bundle --platform=node --format=esm \
 *   --alias:@=./src --outfile=/tmp/nota-tests/video-view.mjs
 * node /tmp/nota-tests/video-view.mjs
 * ```
 *
 * # 这份测试盯的是什么
 *
 * - **第一组是判据**（纯函数）：哪个地址算视频。这里面**全是"写错了不报错、
 *   只是时灵时不灵"的坑**——尤其是带查询串那条（`a.mp4?t=3`，见下）。
 * - **第二组是那张后缀单子本身**：写成 `".mp4"`（多点）或者 `"MP4"`（大写）
 *   都会让它**永远判不出来**，而没有任何东西会抱怨。
 * - **第三组是"挂上了没有"**：NodeView 本体在本仓**测不了**（没有 DOM），
 *   但"写完了没接上"是这一批最容易发生、也最贵的一类错——三种实例少接一处，
 *   症状就是某一块地方还画着破图标。所以这一组去**读源码**：`create.ts` 里
 *   得真的 `.use()` 了、`main.tsx` 里得真的引了那份 CSS、内置文档主题里得
 *   真的有那条 `video`（导出那条路只认元素选择器）。
 *
 * # ⚠️ 这份测试**证明不了**什么
 *
 * - ⚠️ **「`![](a.mp4)` 在屏幕上真的变成播放器了」没验**：`document.createElement`
 *   那一整条路要有真 DOM 才跑得起来（本仓没有 jsdom）。**播放、点一下选中、
 *   拖进度条、全屏**这四件事同样只能开窗目检（`docs/07` 第 88 项）。
 * - ⚠️ **「导出的 HTML 里真的有 `<video>`」没验**：那是 `editor/export.ts` 摘
 *   `innerHTML` 的结果，要靠离屏实例 ＋ 真 DOM，同上一批。
 */

import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fromMarkdown } from "mdast-util-from-markdown";

import {
  videoExtensions,
  isVideoSource,
  imageSourceSelectionRange,
  parseImageMarkdownSource,
} from "@nota-md/core/editor/video-view";
import {
  imageFromHtmlOnly,
  normalizeImageHtmlNodes,
} from "@nota-md/core/editor/image-attrs";
import { htmlImageSource } from "@nota-md/core/editor/image-source-schema";

/* ── 一支极小的测试工装（与 `file-kind.test.ts` 同一套长相）── */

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
    throw new Error(
      `${description}：期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(actual)}`,
    );
  }
}

function read(phaseCorrect: string): string {
  return readFileSync(join(...phaseCorrect.split("/")), "utf8");
}

/* ── 一、判据 ───────────────────────────────────────────────────────── */

group("一、哪个地址算视频");

testCase("那四个后缀都认（大写小写一样认）", () => {
  for (const tail of videoExtensions) {
    equal(isVideoSource(`x.${tail}`), true, `.${tail}`);
    equal(isVideoSource(`x.${tail.toUpperCase()}`), true, `.${tail} 大写`);
  }
});

testCase("⚠️ 带查询串／片段的那种也算（先切掉再取后缀）", () => {
  // ⚠️ 这是这一格**最容易写错**的地方，而且症状很迷惑：不带参数的能播、
  // 带了参数的变回破图标——用户会以为"视频支持时灵时不灵"。
  // `#t=3` 那种是 Media Fragments（从第 3 秒起播），浏览器自己认。
  equal(isVideoSource("a.mp4?t=3"), true, "查询串");
  equal(isVideoSource("a.mp4#t=3"), true, "片段");
  equal(isVideoSource("https://x.test/a/b.mp4?t=3&v=2#t=5"), true, "全都有");
  equal(isVideoSource("a.webm?v=1"), true, "另一种后缀也走同一条路");
});

testCase("⚠️ 图片一律不认（这条判错了就是把一张图当视频播）", () => {
  for (const tail of [
    "png",
    "jpg",
    "jpeg",
    "gif",
    "webp",
    "svg",
    "avif",
    "bmp",
  ]) {
    equal(isVideoSource(`x.${tail}`), false, `.${tail}`);
  }
});

testCase(
  "⚠️ `.mov` / `.mkv` / `.avi` **有意的**不认（容器里的编码不保证播得动）",
  () => {
    // ⚠️ 认了它们、而 WebKitGTK 播不动时的产物是**一块黑框**——比一张破图标更糟：
    // 破图标至少还写着 `alt`。这条判据的理由写在源码里那个常量上，别顺手放宽。
    for (const tail of ["mov", "mkv", "avi", "flv", "wmv"]) {
      equal(isVideoSource(`x.${tail}`), false, `.${tail}`);
    }
  },
);

testCase("点开头的隐藏文件不算（`.bashrc` 没有后缀）", () => {
  equal(isVideoSource(".mp4"), false, "整个名字就是一个点开头的");
  equal(isVideoSource("/home/x/.mp4"), false, "带路径的");
  equal(isVideoSource(""), false, "空串");
});

testCase("没有后缀、或者后缀在目录那一段，都不算", () => {
  equal(isVideoSource("a"), false, "没有点");
  equal(isVideoSource("/a.mp4/b"), false, "点只在目录里");
  equal(isVideoSource("https://x.test/video"), false, "一个没后缀的网址");
});

testCase("路径、相对路径、`data:` 一律只看尾巴", () => {
  equal(isVideoSource("/tmp/素材/演示.MP4"), true, "绝对路径 ＋ 大写");
  equal(isVideoSource("./sub/演示.mp4"), true, "相对路径");
  equal(isVideoSource("C:\\素材\\演示.webm"), true, "反斜杠分隔");
});

/* ── 二、那张后缀单子本身 ───────────────────────────────────────────── */

group("二、后缀单子");

testCase("⚠️ 每条都必须是**小写、不带点**的裸后缀", () => {
  // ⚠️ 写成 `".mp4"`（带点）或 `"MP4"`（大写）的后果不是报错，是**永远判不出来**
  // ——而这个模块里没有任何东西会因此抱怨。
  if (videoExtensions.length === 0) throw new Error("空单子");
  for (const tail of videoExtensions) {
    if (tail !== tail.toLowerCase()) throw new Error(`这条不是小写：${tail}`);
    if (tail.startsWith(".")) throw new Error(`这条带了点：${tail}`);
    if (tail.trim() !== tail)
      throw new Error(`这条首尾有空白：${JSON.stringify(tail)}`);
  }
});

testCase("⚠️ 没有重复项（重复不清不楚，还说明有人复制粘贴时没看）", () => {
  equal(
    new Set(videoExtensions).size,
    videoExtensions.length,
    "去重之后的条数",
  );
});

/* ── 三、⚠️ 挂上了没有（NodeView 本体在这儿测不了）────────────────── */

group("三、⚠️ 三处接线（读源码）");

testCase(
  "`assemble.ts` 真的把文档路径交给 `.use(视频视图(文档路径))` 了",
  () => {
    // ⚠️ 写完不接的症状：`![](a.mp4)` 还画着破图标，而代码"看起来写完了"。
    // ⚠️ 2026-10-07：读的文件从 `create.ts` 换成了 `assemble.ts`——整条 `.use()`
    //    链搬去了那边（`docs/07` 第 89 项），"挂了没有"这件事只有那边答得了。
    const source = read("node_modules/@nota-md/core/src/editor/assemble.ts");
    if (!source.includes('from "./video-view"'))
      throw new Error("assemble.ts 没有引 video-view");
    if (!source.includes(".use(videoView(documentPath))"))
      throw new Error("assemble.ts 引了但没把当前文档路径交给视频/图片视图");
  },
);

testCase("`main.tsx` 真的引了包含视频样式的 Core 编辑器样式", () => {
  // ⚠️ 漏引**不报错**，只是编辑区里那段视频不缩、把正文列顶宽。
  const source = read("src/main.tsx");
  if (!source.includes('import "@nota-md/core/editor.css"'))
    throw new Error("main.tsx 里没有 import @nota-md/core/editor.css");
  const videoStyles = read("node_modules/@nota-md/core/src/styles/video.css");
  if (!videoStyles.includes(".nota-video"))
    throw new Error("Core 编辑器样式没有包含视频规则");
});

testCase("⚠️ 内置文档主题里有那条 `video`（导出那条路全靠它）", () => {
  // ⚠️ 导出会把 `nota-` 开头的类名全摘掉（`editor/export.ts`），所以
  // `node_modules/@nota-md/core/src/styles/video.css` 里那条选择器在导出的 HTML 里**一个字都匹配不上**。
  // 2026-10-18 起安装包只内置 Adwaita；深色主题由同一份 theme.css 拼接颜色
  // 补丁，因此排版规则只存在于这一份。漏掉时症状是导出后视频顶宽。
  const source = read("src/styles/themes/adwaita/theme.css");
  if (!/^video \{/m.test(source) && !/^img,\nvideo \{/m.test(source))
    throw new Error("themes/adwaita/theme.css 里没有 video 那条");
});

group("四、图片的 Markdown 源文行");

testCase("点击后显示、离开后隐藏", () => {
  const source = read("node_modules/@nota-md/core/src/editor/video-view.ts");
  if (!source.includes('source.className = "nota-image-source"'))
    throw new Error("没有图片源文输入框");
  if (!source.includes('sourceIcon.className = "nota-image-source-icon"'))
    throw new Error("图片源文旁边没有前导图片图标");
  if (!source.includes('initial.mediaBody.addEventListener("mousedown"'))
    throw new Error("图片点击仍交给 ProseMirror 绘制节点选区");
  if (!/initial\.isVideo\s*\|\|\s*!\(event instanceof MouseEvent\)\s*\|\|\s*event\.button !== 0/.test(
    source,
  ))
    throw new Error("右键仍会触发图片隐藏源文的显示或隐藏");
  if (source.includes("sourceBody?.select()"))
    throw new Error("图片源文仍会全选并产生蓝色文本选区");
  if (!source.includes("selectNode: () =>"))
    throw new Error("图片没有单独的选中分支");
  if (!source.includes('initial.dom.classList.remove("is-selected")'))
    throw new Error("程序化选中仍会把隐藏源文打开");
  if (!source.includes("deselectNode: ()"))
    throw new Error("图片取消选中时没有收起源文");
});

testCase("隐藏源文不使用输入框外框或焦点色", () => {
  const source = read("node_modules/@nota-md/core/src/styles/video.css");
  if (
    !/\.nota-image-source\s*\{[\s\S]*?padding:\s*0;[\s\S]*?border:\s*0;[\s\S]*?background:\s*transparent;/s.test(
      source,
    )
  )
    throw new Error("图片源文仍带输入框外观");
  if (
    !/\.nota-image-source:focus-visible\s*\{[^}]*outline:\s*none;[^}]*box-shadow:\s*none;/s.test(
      source,
    )
  )
    throw new Error("图片源文聚焦时仍有轮廓");
  if (!/\.nota-image-source\s*\{[\s\S]*?font:\s*inherit;/s.test(source))
    throw new Error("图片源文仍使用代码字体而不是正文样式");
  if (
    !/\.nota-image-source\s*\{[\s\S]*?caret-color:\s*var\(--accent\);/s.test(
      source,
    )
  )
    throw new Error("图片源文没有恢复被编辑区隐藏的光标颜色");
  if (
    /\.nota-image-source\s*\{[\s\S]*?font-family:\s*var\(--font-mono\)/s.test(
      source,
    )
  )
    throw new Error("图片源文仍被固定为等宽字体");
});

testCase("图片源码使用可自动换行的 textarea，长地址不会被截断", () => {
  const view = read("node_modules/@nota-md/core/src/editor/video-view.ts");
  const css = read("node_modules/@nota-md/core/src/styles/video.css");
  if (!view.includes('document.createElement("textarea")'))
    throw new Error("图片源码仍是单行 input");
  if (!view.includes('source.wrap = "soft"'))
    throw new Error("图片源码没有启用软换行");
  if (!view.includes("resizeImageSource(initial.sourceBody)"))
    throw new Error("图片源码没有按内容调整高度");
  if (
    !/\.nota-image-source\s*\{[\s\S]*?white-space:\s*pre-wrap;[\s\S]*?overflow-wrap:\s*anywhere;/s.test(
      css,
    )
  )
    throw new Error("图片源码样式不能自然换行");
  if (
    !/\.nota-image-source-icon\s*\{[\s\S]*?mask:\s*url\("\.\.\/assets\/icons\/nota-insert-image-symbolic\.svg"\)/s.test(
      css,
    )
  )
    throw new Error("图片源码图标没有使用主题化符号资源");
});

testCase("点击无 alt 图片会生成名称并选中源码里的名称", () => {
  const view = read("node_modules/@nota-md/core/src/editor/video-view.ts");
  if (
    !view.includes(
      "alt: automaticImageName(stringValue(currentNode.attrs.src))",
    )
  )
    throw new Error("点击图片没有生成自动名称");
  if (
    !view.includes("imageSourceSelectionRange(") ||
    !view.includes("setSelectionRange(selection.start, selection.end)")
  )
    throw new Error("点击图片没有应用源码选择范围");
});

testCase("图片源码实时刷新；清空源码时删除整张图片", () => {
  const view = read("node_modules/@nota-md/core/src/editor/video-view.ts");
  if (!view.includes('source.addEventListener("input"'))
    throw new Error("图片源码没有 input 实时监听");
  if (!view.includes("parseImageMarkdownSource(source.value)"))
    throw new Error("图片源码没有在输入时实时解析");
  if (!view.includes("removeMedia();"))
    throw new Error("清空源码时没有删除图片");
  if (
    !/view\.state\.tr\.delete\(\s*position,\s*position \+ node\.nodeSize\s*\)/.test(
      view,
    )
  )
    throw new Error("图片节点删除事务缺失");
});

testCase("images expose a delete control and load-failure warning", () => {
  const view = read("node_modules/@nota-md/core/src/editor/video-view.ts");
  const css = read("node_modules/@nota-md/core/src/styles/video.css");
  const exportSource = read("node_modules/@nota-md/core/src/editor/export.ts");
  if (!view.includes('document.createElement("button")'))
    throw new Error("image delete control is missing");
  if (!view.includes('className = "nota-media-delete"'))
    throw new Error("image delete control has no stable class");
  if (!view.includes("removeMedia();"))
    throw new Error("image delete control does not delete the node");
  if (!view.includes('className = "nota-media-error"'))
    throw new Error("image load-failure warning node is missing");
  if (!view.includes('addEventListener("error"'))
    throw new Error("image load failure is not observed");
  if (!css.includes(".nota-media-delete") || !css.includes(".nota-media-error"))
    throw new Error("image delete and warning styles are not wired");
  if (!css.includes("zoom: var(--nota-image-zoom, 1)"))
    throw new Error("image zoom control is not wired");
  if (
    !exportSource.includes('".nota-media-delete"') ||
    !exportSource.includes('".nota-media-error"')
  )
    throw new Error("editing-only image controls remain in export");
});

testCase(
  "switching image sources does not scroll the editor back to selection",
  () => {
    const view = read("node_modules/@nota-md/core/src/editor/video-view.ts");
    equal(
      view.includes(
        'source.addEventListener("blur", () => commitSource(false))',
      ),
      true,
      "blur still forces focus back into the editor",
    );
    equal(
      view.includes("view.focus()"),
      false,
      "image source transitions still use scrolling focus",
    );
    equal(
      view.includes("scrollIntoView()"),
      false,
      "image source transitions still force scrollIntoView",
    );
  },
);

testCase("源文解析保留 alt、地址和可选标题", () => {
  equal(
    JSON.stringify(parseImageMarkdownSource('![图](docs/a.png "标题")')),
    JSON.stringify({
      alt: "图",
      src: "docs/a.png",
      title: "标题",
      syntax: "markdown",
      zoom: 100,
    }),
    "完整图片语法",
  );
  equal(
    JSON.stringify(parseImageMarkdownSource("![](a.png)")),
    JSON.stringify({
      alt: "",
      src: "a.png",
      title: "",
      syntax: "markdown",
      zoom: 100,
    }),
    "空 alt/标题",
  );
  equal(parseImageMarkdownSource("not an image"), null, "坏语法必须拒绝");
});

testCase("clicking an HTML image selects its complete source", () => {
  const source = '<img src="a.png" alt="A" />';
  equal(
    JSON.stringify(
      imageSourceSelectionRange(source, {
        alt: "A",
        syntax: "html",
        zoom: 100,
      }),
    ),
    JSON.stringify({ start: 0, end: source.length }),
    "HTML image range",
  );
  equal(
    JSON.stringify(
      imageSourceSelectionRange("![A](a.png)", {
        alt: "A",
        syntax: "markdown",
        zoom: 100,
      }),
    ),
    JSON.stringify({ start: 2, end: 3 }),
    "Markdown image alt range",
  );
});

testCase("HTML containing only an image uses the Markdown image model", () => {
  equal(
    JSON.stringify(
      imageFromHtmlOnly('<img src="a.png" alt="Example" title="Title" />'),
    ),
    JSON.stringify({
      src: "a.png",
      alt: "Example",
      title: "Title",
      zoom: 100,
      syntax: "html",
      width: "",
      height: "",
    }),
    "standalone image tag",
  );
  equal(
    JSON.stringify(imageFromHtmlOnly("<p><img src='b.png' alt='Second'></p>")),
    JSON.stringify({
      src: "b.png",
      alt: "Second",
      title: "",
      zoom: 100,
      syntax: "html",
      width: "",
      height: "",
    }),
    "paragraph image wrapper",
  );
  equal(
    JSON.stringify(
      imageFromHtmlOnly('<div><img src="c.png" alt="Third"></div>'),
    ),
    JSON.stringify({
      src: "c.png",
      alt: "Third",
      title: "",
      zoom: 100,
      syntax: "html",
      width: "",
      height: "",
    }),
    "div image wrapper",
  );
  equal(
    imageFromHtmlOnly('<img src="a.png"> caption'),
    null,
    "html with extra content",
  );
  equal(
    imageFromHtmlOnly('<img src="a.png" style="zoom:67%;">')?.zoom,
    67,
    "HTML zoom",
  );
  equal(
    JSON.stringify(
      imageFromHtmlOnly(
        '<img src="a.png" alt="Sized" width="92" height="48" />',
      ),
    ),
    JSON.stringify({
      src: "a.png",
      alt: "Sized",
      title: "",
      zoom: 100,
      syntax: "html",
      width: "92",
      height: "48",
    }),
    "HTML image size",
  );
  equal(
    htmlImageSource({
      src: "a&b.png",
      alt: 'A "quote"',
      title: "",
      zoom: 150,
      syntax: "html",
    }),
    '<img src="a&amp;b.png" alt="A &quot;quote&quot;" style="zoom:150%;" />',
    "HTML serialization",
  );
  equal(
    htmlImageSource({
      src: "a.png",
      alt: "Sized",
      title: "",
      width: "92",
      height: "48",
      syntax: "html",
      zoom: 100,
    }),
    '<img src="a.png" alt="Sized" width="92" height="48" />',
    "HTML image size serialization",
  );
  const tree = fromMarkdown(
    '<img src="a.png" alt="Example" title="Title" />',
  ) as {
    children: Array<{
      type: string;
      children?: Array<{
        type: string;
        url?: string;
        alt?: string;
        title?: string;
      }>;
    }>;
  };
  normalizeImageHtmlNodes(tree as never);
  equal(tree.children[0]?.type, "paragraph", "root HTML image wrapper");
  equal(tree.children[0]?.children?.[0]?.type, "image", "root HTML image node");
  equal(
    tree.children[0]?.children?.[0]?.url,
    "a.png",
    "root HTML image source",
  );
});

/* ── 收尾 ─────────────────────────────────────────────────────────────── */

console.log(`\n${"─".repeat(64)}`);
console.log(`通过 ${pass} 条，失败 ${fail} 条`);
if (fail) {
  console.log(`失败的：\n  - ${failed.join("\n  - ")}`);
  process.exitCode = 1;
}
