/**
 * Runnable NodeView cases for `src/editor/math-view.ts`.
 *
 * Covers editing panels, source-box writeback, keyboard and pointer exits,
 * read-only behavior, MathJax preview placement, and the related CSS contract.
 * This uses `tests/fake-dom.ts`; real-browser visuals remain unverified.
 */

import { NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import { readFileSync } from "node:fs";

import { inlinePreviewCenter } from "../src/editor/math-inline-preview";
import {
  inlineMathEditingClass,
  inlineMathInputAtEdge,
  inlineMathInputFocusClass,
} from "../src/editor/math-inline-input";
import { currentFocusPoint, fakeDocumentBody, find, number2 } from "./fake-dom";
import {
  saveToDiskValueStroke,
  block,
  blockPosition,
  create,
  inline,
  inlinePosition,
} from "./math-fixture";
import {
  assertion,
  equal,
  finishMathViewTests,
  flushRefresh,
  group,
  testCase,
} from "./math-view-harness";

/* ── 五、NodeView：面板开合、写回、按键（假 DOM，只跑逻辑）─────────────── */

// ⚠️ 这一组用的工装——真插件那份 `$view` 构造器、假 `EditorView`、`建`——2026-10-07
//    搬去了 `tests/math-fixture.ts`：本组与 `math-wiring.test.ts` 用的是**同一套**
//    地基（复制一份的话两份 Schema 迟早分家，而且不会报错）。这里只 import。

group("五、NodeView 的逻辑（⚠️ 假 DOM：证明不了视觉，只证明「写回哪、面板开不开」）");


await testCase("块：装饰说当前 → 面板开、两根 `$$`、源码框是 textarea、焦点排进框末尾", async () => {
  const { perspective, getState } = create(block("E=mc^2"), blockPosition);
  const dom = perspective.view?.dom;
  if (!dom) throw new Error("没建出 dom");
  equal(getState().doc.nodeAt(blockPosition)?.type.name, "math_block", "文档里那颗就是块公式");
  assertion(dom.classList.contains("nota-math-block"), "根上的类");
  assertion(dom.classList.contains("nota-math-editing"), "面板该开着");
  assertion(!dom.classList.contains("nota-math-readonly"), "可编辑实例不该有只读标记");

  const separator2 = dom.childNodes
    .flatMap((c) => c.childNodes)
    .filter((c) => c.classList.contains("nota-math-delim"));
  equal(separator2.length, 2, "分隔符个数");
  equal(separator2[0]?.textContent, "$$", "前分隔符");
  equal(separator2[1]?.textContent, "$$", "后分隔符");
  // ⚠️ "半透明"是 CSS（`math.css` 里走 `--fg-faint` 加淡入），假 DOM **验不了**：
  //    这里只能确认那两颗元素在场、类名与无障碍标记对得上（真透明度算未验）。
  equal(separator2[0]?.getAttribute("aria-hidden"), "true", "分隔符是纯装饰、不念给读屏器");

  const box2 = find(dom, "nota-math-source");
  assertion(box2, "有源码框");
  equal(box2?.tagName, "TEXTAREA", "块用的是 textarea");
  equal(box2?.value, "E=mc^2", "框里是当前源码");

  await flushRefresh();
  equal(currentFocusPoint(), box2, "焦点排进了源码框");
  equal(box2?.selection[0], "E=mc^2".length, "光标在末尾（接着写，不插到最前面）");
});

await testCase("块：在框里敲字 → 写进 attrs.value（不碰内容），存盘跟着变", () => {
  const { perspective, getState } = create(block("E=mc^2"), blockPosition);
  const box2 = find(perspective.view!.dom, "nota-math-source");
  if (!box2) throw new Error("没有源码框");

  box2.value = "F=ma";
  box2.dispatch("input");

  const changed = getState().doc.nodeAt(blockPosition);
  if (!changed) throw new Error("改完之后节点不见了");
  equal(changed.attrs.value, "F=ma", "attrs.value");
  equal(changed.textContent, "", "内容必须还是空的");
  equal(box2.value, "F=ma", "框里的内容没被写回去（光标没被拽走）");
  equal(saveToDiskValueStroke(changed)[0]?.value, "F=ma", "存盘时交出去的是新源码");
});

await testCase("块：空源码里按退格 → 整块删掉（敲错 `$$␣` 的退路）", () => {
  const { perspective, getState } = create(block(""), blockPosition);
  const box2 = find(perspective.view!.dom, "nota-math-source");
  if (!box2) throw new Error("没有源码框");
  equal(getState().doc.childCount, 3, "起手是三块");

  const event = box2.dispatch("keydown", { key: "Backspace" });
  equal(event.defaultPrevented, true, "该拦下这一下退格");
  equal(getState().doc.childCount, 2, "块被删掉了");
  equal(getState().doc.child(0).type.name, "paragraph", "第一块还是前面那段");
  equal(getState().doc.child(1).type.name, "paragraph", "后面那段没跟着走");
});

await testCase("块：按 Escape → 光标搬到块后面那段正文里、面板收起、正文拿回焦点", async () => {
  const { perspective, getState } = create(block("E=mc^2"), blockPosition);
  const box2 = find(perspective.view!.dom, "nota-math-source");
  if (!box2) throw new Error("没有源码框");
  box2.focus();
  assertion(getState().selection instanceof NodeSelection, "起手是整块选中");

  box2.dispatch("keydown", { key: "Escape" });

  const select = getState().selection;
  assertion(select instanceof TextSelection, "Escape 之后应当是文本光标");
  // 落点是"后面那段正文的开头"（`TextSelection.near` 找的是最近的文本位置）。
  equal(
    select.from,
    blockPosition + getState().doc.nodeAt(blockPosition)!.nodeSize + 1,
    "光标落在块后面那段正文的开头",
  );
  equal(getState().doc.childCount, 3, "文档没被改（Escape 不动文档）");
  await flushRefresh();
  equal(currentFocusPoint(), null, "焦点回到正文（假 DOM 里就是「没有控件拿着」）");
  assertion(!perspective.view!.dom.classList.contains("nota-math-editing"), "面板该收起来");
});

await testCase("块：公式块是文档最后一块时按 Escape → 照样有条退路（别退化成「还选着它」）", () => {
  const { perspective, getState } = create(block("E=mc^2"), blockPosition, false, true, false);
  const box2 = find(perspective.view!.dom, "nota-math-source");
  if (!box2) throw new Error("没有源码框");
  equal(getState().doc.childCount, 2, "公式块就是最后一块");

  // ⚠️ 这一条**故意**会踩到 prosemirror-state 的那句
  //    `TextSelection endpoint not pointing into a node with inline content`：
  //    文档末尾本来就没有"下一个文本块"，本视图这时只能给一个文档末尾的文本光标
  //    （它比"什么都没做"强）。那是它的提醒，不是错误，这里就按住不刷屏。
  const originalWarnInform = console.warn;
  console.warn = () => {};
  try {
    box2.dispatch("keydown", { key: "Escape" });
  } finally {
    console.warn = originalWarnInform;
  }

  const select = getState().selection;
  // ⚠️ 文档末尾没有"下一个文本位置"，`TextSelection.near` 会退回"选中这一块"，
  //    那时本视图改用落在文档末尾的文本光标（浏览器放不放得下是未验的事）。
  assertion(select instanceof TextSelection, "应当是文本光标，而不是又选中了它自己");
  equal(select.from, blockPosition + getState().doc.nodeAt(blockPosition)!.nodeSize, "落在文档末尾");
});

await testCase("块：渲染区不把 KaTeX 的错冒出来（`重画` 自己兜住）", () => {
  const { perspective } = create(block("E=mc^2"), blockPosition);
  const render = find(perspective.view!.dom, "nota-math-render");
  assertion(render, "有渲染区");
  // ⚠️ 假 DOM 不够 KaTeX 用（它要 `insertBefore` / `createElementNS` 那一整套），
  //    所以这里**只断言"没抛出来"**：`重画` 必须自己兜住，异常绝不许冒进 PM。
  //    真 KaTeX 排版成什么样属于未验（见文件头）。
  // ⚠️ 这条实例是**编辑态**（`建` 的默认），所以渲染结果这一版落在悬浮预览里、
  //    `渲染` 那格按设计是空的（`重画` 清成 `""`）——别把空字符串当成"没画"。
  const preview = find(perspective.view!.dom, "nota-math-preview");
  console.log(
    `      （编辑态：渲染区 data-state=${render.dataset.state || "（空＝按设计不画）"}` +
      `、预览 data-state=${preview?.dataset.state || "（空）"}；真 KaTeX 的排版未验）`,
  );
});

await testCase("⚠️ 两态：编辑时**正文那格空着**、渲染结果去悬浮预览（2026-09-26 改的长相）", () => {
  // 用户原话是「行内直接渲染，而不是搞一个框框；输入时仍然正常文本，下方有一个
  // 悬浮框用来实时预览」。所以编辑态与非编辑态**画的地方不一样**：两边都画的话，
  // 行内公式夹在文字里会凭空长出一截——那正是被否掉的那一版。
  const editingView = create(block("E=mc^2"), blockPosition, false, true).perspective.view!.dom;
  const render = find(editingView, "nota-math-render");
  const preview = find(editingView, "nota-math-preview");
  assertion(render && preview, "两格都在树上（可编辑实例）");
  equal(render.dataset.state, "", "编辑态下正文那格是空的（正文显示的是源码）");
  assertion(preview.dataset.state !== "", "编辑态下渲染结果在悬浮预览里");

  const renderedView = create(block("E=mc^2"), blockPosition, false, false).perspective.view!.dom;
  equal(find(renderedView, "nota-math-preview")?.dataset.state, "", "不编辑时悬浮预览是空的");
  assertion(
    find(renderedView, "nota-math-render")?.dataset.state !== "",
    "不编辑时公式画在**正文**里（行内直接渲染）",
  );
});

await testCase("块公式编辑面板有可点击的结束编辑按钮，行内公式没有", () => {
  const blockView = create(block("E=mc^2"), blockPosition, false, true);
  const blockRoot = blockView.perspective.view!.dom;
  const label = find(blockRoot, "nota-math-kind");
  equal(label?.textContent, "Formula", "块公式类型标签");
  equal(label?.tagName, "BUTTON", "结束编辑必须是按钮");
  equal(label?.getAttribute("aria-label"), "Finish editing", "按钮语义");
  label?.dispatch("click");
  assertion(blockView.getState().selection instanceof TextSelection, "点击后退出公式编辑");

  const inlineRoot = create(inline("x^2"), inlinePosition, false, true).perspective.view!.dom;
  equal(number2(inlineRoot, "nota-math-kind"), 0, "行内公式不画类型标签");
});

await testCase("公式与 HTML 源码框恢复可见的原生光标", () => {
  const math = readFileSync("src/styles/math.css", "utf8");
  const inline = readFileSync("src/styles/editor-inline.css", "utf8");
  assertion(/\.nota-math-source\s*\{[^}]*caret-color:\s*var\(--accent\)/s.test(math), "公式源码框光标仍透明");
  assertion(/\.nota-html-source\s*\{[^}]*caret-color:\s*var\(--accent\)/s.test(inline), "HTML 源码框光标仍透明");
});

await testCase("块公式预览居中，源码复用与 Mermaid 相同的 CodeMirror 外壳", () => {
  const math = readFileSync("src/styles/math.css", "utf8");
  const view = readFileSync("src/editor/math-view.ts", "utf8");
  const elements = readFileSync("src/editor/math-view-dom.ts", "utf8");
  assertion(
    /\.nota-math-block:not\(\.nota-math-editing\)\s+\.nota-math-render\s*\{[^}]*text-align:\s*center/s.test(math),
    "块公式非编辑态没有居中",
  );
  assertion(
    /\.nota-math-render\s+mjx-container\[display="true"\]\s*\{[^}]*text-align:\s*center/s.test(math),
    "MathJax display tree is not centered",
  );
  assertion(elements.includes("document.createElement(\"pre\")"), "块公式没有使用统一源码外壳元素");
  assertion(elements.includes("nota-source-surface"), "块公式源码没有接入统一源码表面");
  assertion(
    view.includes('initialStartLanguage: "latex"'),
    "块公式源码没有使用 LaTeX CodeMirror 语言",
  );
  assertion(
    view.includes("nativeLineNumbers: true"),
    "块公式 CodeMirror 没有接入全局行号设置",
  );
});

await testCase("block math stays borderless until editing starts", () => {
  const math = readFileSync("src/styles/math.css", "utf8");
  const inline = readFileSync("src/styles/editor-inline.css", "utf8");
  const dom = create(block("E=mc^2"), blockPosition, false, false).perspective.view!.dom;
  const kind = find(dom, "nota-math-kind");
  assertion(kind, "块公式缺少类型标签");
  assertion(kind?.classList.contains("nota-block-kind"), "块公式标签没有接入统一样式");
  assertion(kind?.parentNode === dom, "块公式标签仍被藏在不可见的面板里");
  assertion(
    !/\.nota-math-block:not\(\.nota-math-editing\):hover[\s\S]*?background:\s*color-mix/s.test(math),
    "块公式静止态仍绘制灰色外框",
  );
  assertion(
    /\.nota-math-editing\.nota-math-block\s+\.nota-math-source-shell\s*\{[^}]*border:\s*1px solid/s.test(math),
    "块公式编辑态源码框缺少边框",
  );
  assertion(
    /\.nota-block-kind::after\s*\{[^}]*content:\s*"<\/>"/s.test(inline),
    "HTML 与 LaTeX 标签字形不一致",
  );
  assertion(
    /\.nota-math-render\s*\{[^}]*cursor:\s*default;/s.test(math),
    "公式渲染区仍使用文本 I-beam 光标",
  );
});

await testCase("行内那一棵也有悬浮预览（两种公式一套长相）", () => {
  const dom = create(inline("x^2"), inlinePosition, false, true).perspective.view!.dom;
  const preview = find(fakeDocumentBody(), "nota-math-preview");
  assertion(preview, "行内也要有悬浮预览那一格");
  assertion(preview.classList.contains("nota-math-preview-floating"), "行内预览没有挂到视口层");
  assertion(preview.classList.contains("nota-math-preview-visible"), "首次进入编辑态预览没有立刻显示");
  equal(preview.style.top, "7px", "预览没有定位在当前公式下方");
  equal(number2(dom, "nota-math-preview"), 0, "行内预览不能参与段落文档流");
  equal(find(dom, "nota-math-render")?.dataset.state, "", "编辑态：行内正文那格同样空着");
});

await testCase("行内公式只有 `$` 弱化，源码保持强调色，预览使用统一的主题浮层", () => {
  const css = readFileSync("src/styles/math.css", "utf8");
  assertion(
    /\.nota-math-inline\.nota-math-editing\s*\{[^}]*background:\s*transparent/s.test(css),
    "行内编辑态仍有选中底色",
  );
  assertion(
    /\.nota-math-editing\.nota-math-inline \.nota-math-delim\s*\{[^}]*color:\s*var\(--fg-faint\)/s.test(css),
    "行内 `$` 没有使用弱化前景色",
  );
  assertion(
    /\.nota-math-editing\.nota-math-inline \.nota-math-source\s*\{[^}]*font:\s*inherit\s*!important;[^}]*font-size:\s*inherit\s*!important;[^}]*line-height:\s*inherit\s*!important;[^}]*vertical-align:\s*baseline\s*!important;[^}]*color:\s*var\(--accent\)/s.test(css),
    "行内源码没有与正文/分隔符共用字体基线",
  );
  assertion(
    /\.nota-math-delim\s*\{[^}]*font:\s*inherit\s*!important;[^}]*font-size:\s*inherit\s*!important;[^}]*line-height:\s*inherit\s*!important;[^}]*vertical-align:\s*baseline\s*!important/s.test(css),
    "行内 `$` 的字号或行高没有继承正文",
  );
  assertion(
    /\.nota-math-inline,[\s\S]*?\.nota-math-inline \.nota-math-panel\s*\{[^}]*white-space:\s*nowrap;[^}]*overflow-wrap:\s*normal;[^}]*line-height:\s*inherit/s.test(css),
    "LaTeX 主题的段落断行规则仍会拆开行内公式",
  );
  assertion(
    /\.nota-math-editing\.nota-math-inline \.nota-math-panel\s*\{[^}]*display:\s*inline;[^}]*width:\s*auto/s.test(css),
    "行内公式面板没有与正文共用同一行盒",
  );
  assertion(
    !/\.nota-math-delim\s*\{[^}]*animation:/s.test(css),
    "行内公式分隔符仍在重复播放入场动画",
  );
  assertion(
    /\.nota-math-preview\.nota-math-preview-floating\s*\{[^}]*position:\s*fixed;[^}]*transform:\s*translateX\(-50%\);[^}]*align-items:\s*center;[^}]*justify-content:\s*center/s.test(css),
    "行内预览没有脱离文档流，或没有按公式中心居中",
  );
  assertion(
    /\.nota-math-preview-floating\.nota-math-preview-visible\s*\{[^}]*display:\s*flex/s.test(css),
    "行内预览的打开态不是 flex 居中盒",
  );
  assertion(
    /body > \.nota-math-preview\.nota-math-preview-floating\s*\{[^}]*z-index:\s*calc\(var\(--z-editor-widget,\s*24\) \+ 4\)/s.test(css),
    "行内公式预览仍会被表格选区覆盖",
  );
  assertion(
    /body > \.nota-math-suggest\s*\{[^}]*position:\s*fixed;[^}]*z-index:\s*calc\(var\(--z-popup,\s*40\) - 1\)/s.test(css),
    "LaTeX 补全仍在表格单元格内部被裁切",
  );
  assertion(
    /body > \.nota-math-preview\.nota-math-preview-floating\s*\{[^}]*background:\s*var\(--bg-raised\)/s.test(css),
    "行内公式预览仍是与主题割裂的黑色浮层",
  );
  assertion(
    /body > \.nota-math-preview\.nota-math-preview-floating\s*\{[^}]*width:\s*max-content\s*!important/s.test(css),
    "inline MathJax preview does not keep its natural width",
  );
  assertion(
    /body > \.nota-math-preview\.nota-math-preview-floating\s*\{[^}]*box-shadow:\s*none;[^}]*filter:\s*drop-shadow/s.test(
      css,
    ),
    "the floating preview shadow does not cover the top triangle",
  );
  assertion(
    /nota-math-preview-floating::before\s*\{[^}]*bottom:\s*calc\(100% - 1px\)/s.test(css),
    "the floating preview triangle is detached from the box border",
  );
  assertion(
    css.includes("background: #ffff00") && css.includes("color: #cc0000"),
    "MathJax error colors are not fixed across themes",
  );
  assertion(
    !/\.katex\b/.test(css),
    "legacy KaTeX selectors remain in math.css",
  );
  equal(
    JSON.stringify(inlinePreviewCenter({
      left: 100,
      right: 150,
      top: 0,
      bottom: 20,
      width: 50,
      height: 20,
    } as DOMRect)),
    JSON.stringify({ left: 125, top: 27 }),
    "预览锚点没有落在公式水平中心与下方 7px",
  );
});

await testCase("空公式在编辑态：占位卡落在**悬浮预览**里，正文那格仍然是空的", () => {
  const dom = create(block(""), blockPosition, false, true).perspective.view!.dom;
  equal(number2(dom, "nota-math-note"), 1, "空源码要有一张占位卡（不然屏幕上一片空）");
  equal(number2(find(dom, "nota-math-render")!, "nota-math-note"), 0, "正文那格不许有卡");
  equal(number2(find(dom, "nota-math-preview")!, "nota-math-note"), 1, "卡在悬浮预览里");
});

await testCase("空的行内公式不显示任何预览，内容出现后才创建预览", () => {
  const { perspective } = create(inline(""), inlinePosition, false, true);
  const dom = perspective.view!.dom;
  const emptyPreview = find(fakeDocumentBody(), "nota-math-preview");
  assertion(emptyPreview, "行内预览元素应存在但不可见");
  equal(number2(emptyPreview, "nota-math-note"), 0, "空行内公式不应显示占位预览");
  equal(emptyPreview.classList.contains("nota-math-preview-visible"), false, "空行内公式的预览仍可见");

  const box2 = find(dom, "nota-math-source");
  if (!box2) throw new Error("没有源码框");
  box2.value = "\\L";
  box2.dispatch("input");
  const preview = find(fakeDocumentBody(), "nota-math-preview");
  assertion(preview, "有源码后预览元素消失了");
  assertion(preview.classList.contains("nota-math-preview-visible"), "有源码后预览仍不可见");
  equal(preview.dataset.state, "loading", "有源码后没有启动 MathJax 预览");
});

await testCase("行内：面板开、源码框是 input、整体是行内元素、敲字写进**内容**", () => {
  const { perspective, getState } = create(inline("x^2"), inlinePosition);
  const dom = perspective.view!.dom;
  assertion(dom.classList.contains("nota-math-inline"), "根上的类");
  assertion(dom.classList.contains("nota-math-editing"), "面板该开着");
  equal(dom.tagName, "SPAN", "行内整体必须是行内元素（div 会把段落劈开）");

  const box2 = find(dom, "nota-math-source");
  equal(box2?.tagName, "INPUT", "行内用的是 input");
  equal(box2?.value, "x^2", "框里是当前源码");
  equal(box2?.placeholder, "", "行内空公式不应显示示例占位提示");
  equal(box2?.getAttribute("size"), null, "行内源码框仍在用原生字符列数");
  equal(box2?.style["--nota-math-source-width"], "9px", "非空源码没有可见的兜底光标槽");
  equal(box2?.style.width, "9px", "非空源码没有设置兜底直接宽度");
  const separator2 = box2?.parentNode?.childNodes.filter((c) => c.classList.contains("nota-math-delim"));
  equal(separator2?.length, 2, "行内也是两颗分隔符");
  equal(separator2?.[0]?.textContent, "$", "行内分隔符是单个 `$`");

  box2!.value = "y_1+1";
  box2!.dispatch("input");
  equal(box2?.getAttribute("size"), null, "输入后源码框又落回原生字符列数");
  equal(box2?.style["--nota-math-source-width"], "9px", "输入后非空源码退回了一像素空槽");
  equal(box2?.style.width, "9px", "输入后没有保留最小可见宽度");
  const changed = getState().doc.nodeAt(inlinePosition);
  if (!changed) throw new Error("改完之后节点不见了");
  equal(changed.textContent, "y_1+1", "内容");
  equal("value" in changed.attrs, false, "行内节点不许有 value 属性");
  equal(saveToDiskValueStroke(changed)[0]?.value, "y_1+1", "存盘时交出去的是新源码");
});

await testCase("点击行内公式左右边缘会直接进入源码框对应边界", async () => {
  const { perspective } = create(inline("x"), inlinePosition);
  const dom = perspective.view!.dom;
  const panel = find(dom, "nota-math-panel");
  const before = find(dom, "nota-math-hit-before");
  const after = find(dom, "nota-math-hit-after");
  const box2 = find(dom, "nota-math-source");
  assertion(panel && before && after && box2, "行内公式缺少边缘命中区或源码框");

  panel.dispatch("mousedown", { target: before });
  equal(box2.selection[0], 0, "点击左边缘后光标不在源码开头");
  box2.blur();
  panel.dispatch("mousedown", { target: after });
  equal(box2.selection[0], 1, "点击右边缘后光标不在源码末尾");
});

await testCase("在行内源码框内按下鼠标不会阻断原生文本选择", () => {
  const { perspective } = create(inline("x^2"), inlinePosition);
  const dom = perspective.view!.dom;
  const panel = find(dom, "nota-math-panel");
  const box2 = find(dom, "nota-math-source");
  assertion(panel && box2, "行内公式缺少面板或源码框");
  const event = panel.dispatch("mousedown", { target: box2 });
  equal(event.defaultPrevented, false, "源码框内的 mousedown 被面板拦截了");
});

await testCase("行内：Enter 当「确认」，别的键不拦", () => {
  const { perspective, getState } = create(inline("x"), inlinePosition);
  const box2 = find(perspective.view!.dom, "nota-math-source");
  if (!box2) throw new Error("没有源码框");
  equal(box2.dispatch("keydown", { key: "a" }).defaultPrevented, false, "普通键不许拦");
  equal(box2.dispatch("keydown", { key: "Enter" }).defaultPrevented, true, "Enter 要拦");
  equal(getState().doc.nodeAt(inlinePosition)?.textContent, "x", "文档没变");
});

await testCase("行内：源码末尾按 Right 退出公式，后续输入留在 `$…$` 外", () => {
  const { view, perspective, getState } = create(inline("x"), inlinePosition);
  const box2 = find(perspective.view!.dom, "nota-math-source");
  if (!box2) throw new Error("没有源码框");
  box2.setSelectionRange(1, 1);
  box2.focus();
  assertion(
    view.dom.classList.contains(inlineMathEditingClass),
    "源码框聚焦后没有让正文覆盖光标停绘",
  );
  assertion(
    view.dom.classList.contains(inlineMathInputFocusClass),
    "行内源码聚焦时没有标记内部编辑器焦点",
  );
  assertion(
    getState().selection instanceof NodeSelection,
    "entering the source editor should preserve the formula node selection",
  );
  equal(box2.dispatch("keydown", { key: "ArrowRight" }).defaultPrevented, true, "Right 要退出公式");
  assertion(
    !view.dom.classList.contains(inlineMathInputFocusClass),
    "退出公式后内部编辑器焦点标记没有清掉",
  );
  assertion(
    perspective.view!.dom.classList.contains("nota-math-editing"),
    "闭 `$` 外侧应继续显示源码",
  );
  assertion(
    !view.dom.classList.contains(inlineMathEditingClass),
    "闭 `$` 外侧不应由输入控件持有焦点",
  );
  assertion(getState().selection instanceof TextSelection, "退出后应是正文文本光标");
  view.dispatch(getState().tr.insertText("你"));
  equal(getState().doc.nodeAt(inlinePosition)?.textContent, "x", "公式源码里没有混入正文");
  assertion(getState().doc.textContent.includes("你"), "正文输入没有落到公式外");
});

await testCase("仅贴住公式边界时显示源码，但不抢输入框焦点", async () => {
  const { view, perspective } = create(inline("x"), inlinePosition, false, false);
  assertion(perspective.view!.dom.classList.contains("nota-math-editing"), "边界没有显示源码");
  await flushRefresh();
  equal(currentFocusPoint(), null, "边界光标被输入框抢走了");
  equal(
    view.dom.classList.contains(inlineMathEditingClass),
    false,
    "边界态错误地隐藏了正文覆盖光标",
  );
});

await testCase("行内源码边界判断不会因 WebKit 的空选区字段把 Right 吃掉", () => {
  equal(
    inlineMathInputAtEdge({ value: "\\LaTeX", selectionStart: 6, selectionEnd: 6 }, "end"),
    true,
    "末尾 Right 没有识别到闭 `$` 前的位置",
  );
  equal(
    inlineMathInputAtEdge({ value: "\\LaTeX", selectionStart: 0, selectionEnd: 0 }, "start"),
    true,
    "开头 Left 没有识别到开 `$` 后的位置",
  );
  equal(
    inlineMathInputAtEdge({ value: "\\LaTeX", selectionStart: 3, selectionEnd: 3 }, "end"),
    false,
    "正文中间的方向键被误判为退出公式",
  );
  equal(
    inlineMathInputAtEdge({ value: "x", selectionStart: null, selectionEnd: null }, "end"),
    false,
    "未知选区不能被猜成公式边界",
  );
});

await testCase("`1$…$2`：Right 能越过闭 `$`，2 前不生成新段落", () => {
  const { view, perspective, getState, position } = create(
    inline("x"),
    inlinePosition,
    false,
    true,
    true,
    { before: "1", after: "2" },
  );
  const box2 = find(perspective.view!.dom, "nota-math-source");
  if (!box2) throw new Error("没有源码框");
  box2.setSelectionRange(1, 1);
  box2.dispatch("keydown", { key: "ArrowRight" });
  const node = getState().doc.nodeAt(position);
  if (!node) throw new Error("公式节点消失");
  equal(
    getState().selection.from,
    position + node.nodeSize,
    "光标没有落在闭 `$` 与 2 之间",
  );
  equal(getState().doc.childCount, 3, "公式前后文字不应生成额外段落");
  equal(getState().doc.child(1).childCount, 3, "段落应仍是 1、公式、2 三颗行内节点");
  view.dispatch(getState().tr.insertText("Z"));
  equal(getState().doc.child(1).textContent, "1xZ2", "公式后的输入位置错误");
});

await testCase("行内：源码开头按 Left 退出公式，后续输入留在 `$…$` 前", () => {
  const { view, perspective, getState } = create(inline("x"), inlinePosition);
  const box2 = find(perspective.view!.dom, "nota-math-source");
  if (!box2) throw new Error("没有源码框");
  box2.setSelectionRange(0, 0);
  equal(box2.dispatch("keydown", { key: "ArrowLeft" }).defaultPrevented, true, "Left 要退出公式");
  assertion(getState().selection instanceof TextSelection, "退出后应是正文文本光标");
  view.dispatch(getState().tr.insertText("你"));
  equal(
    getState().doc.nodeAt(inlinePosition + 1)?.textContent,
    "x",
    "公式源码里没有混入正文",
  );
  equal(getState().doc.child(1).textContent, "你x", "正文输入应落在公式前");
});

await testCase("行内：源码末尾按 Delete 删除闭分隔符并留在正文", () => {
  const { view, perspective, getState, position } = create(inline("\\LaTeX"), inlinePosition);
  const box2 = find(perspective.view!.dom, "nota-math-source");
  if (!box2) throw new Error("没有源码框");
  box2.focus();
  box2.setSelectionRange("\\LaTeX".length, "\\LaTeX".length);
  const event = box2.dispatch("keydown", { key: "Delete" });
  equal(event.defaultPrevented, true, "末尾 Delete 没有被拦截");
  equal(getState().doc.child(1).textContent, "$\\LaTeX", "闭分隔符没有转换成普通文本");
  equal(getState().selection.from, position + "$\\LaTeX".length, "光标没有落在源码右侧");
  equal(getState().doc.child(1).child(0).type.name, "text", "公式节点没有被释放为普通文本");
});

await testCase("行内：源码开头按 Backspace 删除开分隔符并留在正文", () => {
  const { view, perspective, getState, position } = create(inline("\\LaTeX"), inlinePosition);
  const box2 = find(perspective.view!.dom, "nota-math-source");
  if (!box2) throw new Error("没有源码框");
  box2.focus();
  box2.setSelectionRange(0, 0);
  const event = box2.dispatch("keydown", { key: "Backspace" });
  equal(event.defaultPrevented, true, "开头 Backspace 没有被拦截");
  equal(getState().doc.child(1).textContent, "\\LaTeX$", "开分隔符没有转换成普通文本");
  equal(getState().selection.from, position, "光标没有落在源码左侧");
  equal(getState().doc.child(1).child(0).type.name, "text", "公式节点没有被释放为普通文本");
});

await testCase("行内：源码末尾反斜杠不会额外撑开右侧 `$`", () => {
  const { perspective } = create(inline("x"), inlinePosition);
  const dom = perspective.view!.dom;
  const box2 = find(dom, "nota-math-source");
  if (!box2) throw new Error("没有源码框");
  box2.value = "\\";
  box2.dispatch("input");
  assertion(dom.classList.contains("nota-math-trailing-backslash"), "末尾反斜杠状态没有更新");
  const closing = find(dom, "nota-math-delim-close");
  assertion(!!closing, "闭分隔符没有专用类");
  const css = readFileSync("src/styles/math.css", "utf8");
  assertion(
    !/nota-math-trailing-backslash[^{]*nota-math-delim-close\s*\{[^}]*margin-inline-start/s.test(css),
    "末尾反斜杠仍被 CSS 额外撑开，右侧 `$` 会出现空隙",
  );
});

await testCase("只读实例：**不给面板**（连挂件都不挂），也不抢焦点", async () => {
  const { perspective, getState } = create(block("E=mc^2"), blockPosition, true);
  const dom = perspective.view!.dom;
  assertion(dom.classList.contains("nota-math-readonly"), "根上该有只读标记");
  equal(number2(dom, "nota-math-panel"), 0, "只读实例不许把面板挂上树");
  equal(number2(dom, "nota-math-source"), 0, "只读实例不许把源码框挂上树");
  equal(number2(dom, "nota-math-preview"), 0, "只读实例也不许把悬浮预览挂上树");
  equal(dom.classList.contains("nota-math-editing"), false, "只读实例不许进编辑态");
  equal(number2(dom, "nota-math-upstream"), 1, "只读实例该画上游那棵树");
  await flushRefresh();
  equal(currentFocusPoint(), null, "只读实例不许抢焦点");
  equal(getState().doc.child(1).attrs.value, "E=mc^2", "只读实例不改文档");
});

await testCase("没被选中（装饰没来）时：进不了编辑态，也不抢焦点", () => {
  const { perspective } = create(block("E=mc^2"), blockPosition, false, false);
  const dom = perspective.view!.dom;
  equal(dom.classList.contains("nota-math-editing"), false, "面板不该开");
  equal(number2(dom, "nota-math-panel"), 1, "面板元素在（可编辑实例），只是 CSS 收着");
  equal(currentFocusPoint(), null, "没当前就不许抢焦点");
});

console.log(`\n${"─".repeat(64)}`);
finishMathViewTests();
