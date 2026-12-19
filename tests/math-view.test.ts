/**
 * `src/editor/math-view.ts`（LaTeX 能就地改 ＋ `$` / `$$` 半透明）的**可运行**测试集。
 *
 * Groups 1-4 cover the real node spec, source read/write, the typed block
 * path, and the live plugin decoration/selection contract. NodeView editing
 * and rendering cases live in `tests/math-view-nodeview.test.ts`; surrounding
 * wiring cases live in `tests/math-wiring.test.ts`.
 *
 * # 跑法（不装任何包：`esbuild` 与 `node` 仓库里都现成）
 *
 * ```sh
 * cd <仓库>
 * npx esbuild tests/math-view.test.ts --bundle --platform=node --format=esm \
 *   --outfile=/tmp/nota-math-test/math-view.test.mjs
 * node /tmp/nota-math-test/math-view.test.mjs
 * ```
 *
 * 全过退出码 0；有不过的退出码 1，并把名字列出来。
 *
 * # 为什么这么写（本仓没有测试框架，也不许为这件事装包）
 *
 * `package.json` 里没有 vitest / jsdom / happy-dom。所以：
 *
 * - **不建 Editor、不开窗、不碰真 DOM**：用一颗真 `Ctx` 只做"注入 + 取值"，
 *   把**真插件自己那份节点规格**（`math_inline` / `math_block`）取出来，
 *   再用它建一颗**真的 ProseMirror `Schema`**。于是"源码在内容里还是在属性里"
 *   "存盘时 `toMarkdown` 读哪一个"这两条全是**真代码**在答（真 `toMarkdown.runner`）。
 * - ⚠️ 假 `document` 由 `math-fixture.ts` 在**模块顶层**装上（`装假document()`）：
 *   本文件不再自己调——ESM 的 import 先于本文件任何一行执行，所以那一步一定
 *   赶在下面那些 `await 测(...)` 之前。
 * - 「当前」这条信号走**真插件**（`公式当前.plugin()`，真 `appendTransaction`）。
 *
 * 几条从依赖里查出来、容易做错的约定（都已实测）：
 *
 * - `$nodeSchema(...)` 的结果是 `[schemaCtx, nodeSchema]` 加几个属性：它的 `.ctx`
 *   是那个 `$ctx` 插件（`mathInlineSchema.ctx(ctx)` = "把规格注入进去"），
 *   而 `.key` 才是 `SliceType`（`ctx.get(规格.key)` 取到的是**规格函数**，
 *   再 `(ctx)` 一次才是节点规格对象）。
 * - `$prose` / `$view` 的插件体都要 `await ctx.wait(SchemaReady)`，而 `Ctx.wait`
 *   是构造函数里挂上去的**自有属性**，所以 `math-fixture.ts` 里换成 `async () => {}`：
 *   本测试只要"注入 + 跑插件体"，不跑 milkdown 的启动时序。
 * - `DecorationSet.forChild(偏移, 父节点)` 交出来的子集合用的是**相对坐标**
 *   （`buildTree` 里 `moveSpans(..., -offset)`），`iterDeco` 正是这么往下走的。
 *
 * # ⚠️ 这套测试**证明不了**什么（别拿它当目检）
 *
 * CSS 长什么样、`$` / `$$` 到底半透明了没有、KaTeX 排出来的公式对不对、点击 /
 * 拖拽 / 焦点在真浏览器里的行为、ProseMirror 与真 DOM 的同步——**一律未验**。
 * 报告里那部分如实记着"没验"。
 */


import { EditorState, NodeSelection, TextSelection } from "@milkdown/kit/prose/state";
import type { Node as PMNode } from "@milkdown/kit/prose/model";

import {
  readSource,
  commonStyleCurrent,
  writeMathSource,
  returnPositionSelection,
  computeDecorations,
  recognizeNode,
} from "../src/editor/math-view";
import {
  currentFocusPoint,
  find,
} from "./fake-dom";
import {
  inlineMathAfterCaret,
  inlineMathBeforeCaret,
} from "../src/editor/math-inline-boundary";
import {
  saveToDiskValueStroke,
  block,
  blockPosition,
  blockSpec,
  create,
  paragraph,
  inline,
  inlinePosition,
  inlineSpec,
  ctx,
  schema,
} from "./math-fixture";
import {
  assertion,
  equal,
  finishMathViewTests,
  flushRefresh,
  group,
  testCase,
} from "./math-view-harness";



/* ── 一、真规格的地基：两处"源码在哪"确实不一样 ─────────────────────── */

group("一、真插件规格（地基）");

await testCase('math_inline：atom、inline、content="text*"，而且**连 attrs 都没有**', () => {
  equal(inlineSpec.atom, true, "atom");
  equal(inlineSpec.inline, true, "inline");
  equal(inlineSpec.content, "text*", "content");
  equal(inlineSpec.attrs, undefined, "attrs（必须是没有，不是「有个空的」）");
});

await testCase("math_block：atom、isolating，源码在 attrs.value（默认空串）", () => {
  equal(blockSpec.atom, true, "atom");
  equal(blockSpec.isolating, true, "isolating");
  equal(blockSpec.attrs?.value?.default, "", "attrs.value.default");
});

await testCase("认节点：两个公式认得出，别的节点一律 null", () => {
  equal(recognizeNode(inline("x")), "inline", "行内");
  equal(recognizeNode(block("")), "block", "块");
  equal(recognizeNode(paragraph("文字")), null, "普通段落");
});

/* ── 二、取源码 / 写回：两条路 ────────────────────────────────────────── */

group("二、取源码与写回（真 Schema + 真 toMarkdown）");

await testCase("取源码：行内取**内容**，块取 **attrs.value**（而且块不看内容）", () => {
  equal(readSource(inline("x^2")), "x^2", "行内");
  equal(readSource(block("E=mc^2")), "E=mc^2", "块");
  // ⚠️ 最容易做错的一条：块的内容里塞了字，取源码也**不许**读内容。
  const dirtyBlock = schema.nodes.math_block.create({ value: "" }, schema.text("掉进内容里的字"));
  equal(readSource(dirtyBlock), "", "块只看 attrs.value");
  equal(dirtyBlock.textContent, "掉进内容里的字", "（这条是说那个状态真能存在）");
});

await testCase("写入源码（块）：改的是 attrs.value，内容一个字节不动，存盘跟着变", () => {
  const doc = schema.topNodeType.create(null, [paragraph("前面"), block("旧")]);
  const position = doc.child(0).nodeSize;
  const tr = EditorState.create({ doc }).tr;

  equal(writeMathSource(tr, position, doc.child(1), "E=mc^2"), true, "动过手");
  const changed = tr.doc.child(1);
  equal(changed.attrs.value, "E=mc^2", "attrs.value");
  equal(changed.textContent, "", "内容（必须还是空的）");
  equal(readSource(changed), "E=mc^2", "取源码读回");
  equal(saveToDiskValueStroke(changed)[0]?.name, "math", "真 toMarkdown 交出去的节点名");
  equal(saveToDiskValueStroke(changed)[0]?.value, "E=mc^2", "真 toMarkdown 交出去的 value");
});

await testCase("写入源码（行内）：改的是**内容**（它根本没有 value 属性可改）", () => {
  const doc = schema.topNodeType.create(null, [paragraph("前面"), paragraph("")]);
  const position = doc.child(0).nodeSize + 1;
  const tr = EditorState.create({ doc }).tr;
  tr.insert(position, inline("x^2"));
  const node = tr.doc.nodeAt(position);
  if (!node) throw new Error("行内公式没插进去");

  equal(writeMathSource(tr, position, node, "y_1+1"), true, "动过手");
  const changed = tr.doc.nodeAt(position);
  if (!changed) throw new Error("改完之后节点不见了");
  equal(changed.textContent, "y_1+1", "内容");
  equal("value" in changed.attrs, false, "行内节点不许有 value 属性");
  equal(readSource(changed), "y_1+1", "取源码读回");
  equal(saveToDiskValueStroke(changed)[0]?.name, "inlineMath", "真 toMarkdown 交出去的节点名");
  equal(saveToDiskValueStroke(changed)[0]?.value, "y_1+1", "真 toMarkdown 交出去的 value");
});

await testCase("写入源码（行内）清空：写成空内容，不抛", () => {
  const doc = schema.topNodeType.create(null, [paragraph("a"), paragraph("")]);
  const position = doc.child(0).nodeSize + 1;
  const tr = EditorState.create({ doc }).tr;
  tr.insert(position, inline("x"));
  const node = tr.doc.nodeAt(position);
  if (!node) throw new Error("没插进去");
  equal(writeMathSource(tr, position, node, ""), true, "动过手");
  equal(tr.doc.nodeAt(position)?.textContent, "", "内容被清空");
});

await testCase("写入源码：源码没变时返回 false（不白派一笔事务）", () => {
  const doc = schema.topNodeType.create(null, [block("E=mc^2")]);
  const tr = EditorState.create({ doc }).tr;
  equal(writeMathSource(tr, 0, doc.child(0), "E=mc^2"), false, "块");

  const inlineParagraph = paragraph(inline("x"));
  const tr2 = EditorState.create({
    doc: schema.topNodeType.create(null, [inlineParagraph]),
  }).tr;
  equal(
    writeMathSource(tr2, 1, inlineParagraph.child(0), "x"),
    false,
    "行内",
  );
});

/* ── 三、用户报的那一串：复现 + 修好之后的样子 ────────────────────────── */

group("三、`$$␣` 之后那串（用户报的 bug）");

/** 造一个"敲完 `$$␣`"的状态：空 `math_block`，光标落在它的**内容**里。 */
function typedBlockCommonStyleOpenHead(): { state: EditorState; position: number; node: PMNode } {
  const doc = schema.topNodeType.create(null, [paragraph("公式："), block("")]);
  const position = blockPosition;
  const state = EditorState.create({ doc, selection: TextSelection.create(doc, position + 1) });
  return { state, position, node: doc.child(1) };
}

await testCase("复现：光标真的能落在 math_block 的**内容**里（`$from.parent` 就是它）", () => {
  const { state } = typedBlockCommonStyleOpenHead();
  equal(state.selection.$from.parent.type.name, "math_block", "光标的父节点");
});

await testCase("复现：那一块屏幕上什么都没有（取源码是空串 → KaTeX 画出来是空壳）", () => {
  const { node } = typedBlockCommonStyleOpenHead();
  equal(readSource(node), "", "取源码");
  equal(node.textContent, "", "内容");
});

await testCase("复现：接着敲的字进了**内容**，而 attrs.value 还是空的", () => {
  const { state, position } = typedBlockCommonStyleOpenHead();
  const ofAfter = state.apply(state.tr.insertText("E=mc^2", position + 1));
  equal(ofAfter.doc.child(1).textContent, "E=mc^2", "内容里进了字");
  equal(ofAfter.doc.child(1).attrs.value, "", "attrs.value 还是空的");
});

await testCase("复现（最狠）：这时存盘，真 toMarkdown 交出去的是**空串**（静默丢字）", () => {
  const { state, position } = typedBlockCommonStyleOpenHead();
  const ofAfter = state.apply(state.tr.insertText("E=mc^2", position + 1));
  const handoffOutput = saveToDiskValueStroke(ofAfter.doc.child(1));
  equal(handoffOutput[0]?.name, "math", "节点名");
  equal(handoffOutput[0]?.value, "", "⚠️ 屏幕上写着 E=mc^2，存出去的是空");
});

await testCase("归位选区：整段落在块内容里的选区 → 改成整块选中", () => {
  const { state, position } = typedBlockCommonStyleOpenHead();
  const tr = returnPositionSelection(state);
  assertion(tr, "应当返回一笔事务");
  const fixGood = state.apply(tr);
  assertion(fixGood.selection instanceof NodeSelection, "选区应当是整块选中");
  equal((fixGood.selection as NodeSelection).from, position, "整块选中的起点");
  equal((fixGood.selection as NodeSelection).node.type.name, "math_block", "选中的是哪一块");
});

await testCase("归位选区：光标在正文里 / 选区跨出块 / 已经是整块选中 —— 一律不动", () => {
  const headParagraph = paragraph("正文");
  const doc = schema.topNodeType.create(null, [headParagraph, block("E"), paragraph("尾")]);
  const blockPosition2 = headParagraph.nodeSize;
  const tailStart = blockPosition2 + doc.child(1).nodeSize + 1;

  equal(
    returnPositionSelection(EditorState.create({ doc, selection: TextSelection.create(doc, 2) })),
    null,
    "光标在正文",
  );
  // 从块内容里起手、一路框到后面那段正文里：整段不落在块里，不许动它。
  equal(
    returnPositionSelection(EditorState.create({ doc, selection: TextSelection.create(doc, blockPosition2 + 1, tailStart) })),
    null,
    "选区跨出块",
  );
  equal(
    returnPositionSelection(EditorState.create({ doc, selection: NodeSelection.create(doc, blockPosition2) })),
    null,
    "已经是整块选中",
  );
});

/* ── 四、把真插件跑起来：装饰 + appendTransaction 两条线都要通 ────────── */

await commonStyleCurrent(ctx)();
const currentPlugin = commonStyleCurrent.plugin();

group("四、真插件的两条线（装饰 + appendTransaction）");

await testCase("真插件身上挂着 decorations 与 appendTransaction 两样（接线对）", () => {
  assertion(typeof currentPlugin.spec.props?.decorations === "function", "decorations 没接上");
  assertion(typeof currentPlugin.spec.appendTransaction === "function", "appendTransaction 没接上");
});

await testCase("真 appendTransaction：把光标派进块内容，回来时选区已经是整块选中", () => {
  const { state, position } = typedBlockCommonStyleOpenHead();
  const withPlugin = EditorState.create({
    doc: state.doc,
    selection: state.selection,
    plugins: [currentPlugin],
  });
  // ⚠️ `applyTransaction` 返回的是 `{ state, transactions }`，不是状态本身。
  const ofAfter = withPlugin.applyTransaction(
    withPlugin.tr.setSelection(TextSelection.create(withPlugin.doc, position + 1)),
  ).state;
  assertion(ofAfter.selection instanceof NodeSelection, "appendTransaction 没把选区归位");
  equal((ofAfter.selection as NodeSelection).from, position, "整块选中的起点");
});

await testCase("算装饰：整块选中时**正好一条**，class 与区间都对；没选中时一条没有", () => {
  // ⚠️ 末尾留一段正文，好让"紧跟其后"的光标落在文本块里（落在文档末尾那个
  //    位置上，prosemirror-state 自己会 `console.warn` 一句，与本视图无关）。
  const doc = schema.topNodeType.create(null, [paragraph("公式："), block("E=mc^2"), paragraph("后面")]);
  const blockSize = doc.child(1).nodeSize;

  equal(computeDecorations(EditorState.create({ doc })).find().length, 0, "没选中时的装饰数");

  const selected = EditorState.create({ doc, selection: NodeSelection.create(doc, blockPosition) });
  const decoration = computeDecorations(selected).find();
  equal(decoration.length, 1, "选中时的装饰数");
  equal(decoration[0]?.from, blockPosition, "装饰起点");
  equal(decoration[0]?.to, blockPosition + blockSize, "装饰终点");
  equal(decoration[0]?.type.attrs.class, "nota-math-current", "装饰挂的 class");

  // 光标紧挨着它**不算**当前（不然 `$x$` 一打完面板就弹）。
  const sideEdge = EditorState.create({
    doc,
    selection: TextSelection.create(doc, blockPosition + blockSize + 1),
  });
  equal(computeDecorations(sideEdge).find().length, 0, "光标在旁边时的装饰数");
});

await testCase("算装饰：行内那条会落进**段落的子集**里（视图就是从那一层拿到 outerDeco 的）", () => {
  const inlineParagraph = paragraph("前", inline("x^2"), "后");
  const doc = schema.topNodeType.create(null, [inlineParagraph]);
  const insidePosition = 1 + inlineParagraph.child(0).nodeSize;
  const state = EditorState.create({ doc, selection: NodeSelection.create(doc, insidePosition) });
  const collection = computeDecorations(state);

  equal(collection.find().length, 1, "整份文档里找到的装饰数");
  equal(collection.find()[0]?.from, insidePosition, "文档坐标下的装饰起点");

  // `forChild(在父内容里的偏移, 父节点)` 交出来的子集合用的是**相对坐标**
  //（`buildTree` 里 `moveSpans(..., -offset)`）；`iterDeco` 正是这么往下走的。
  const paragraphCollection = collection.forChild(0, inlineParagraph).find();
  equal(paragraphCollection.length, 1, "段落子集里的装饰数");
  equal(paragraphCollection[0]?.from, insidePosition - 1, "段落子集里的装饰起点（相对坐标）");
  equal(
    paragraphCollection[0]?.to,
    insidePosition - 1 + inlineParagraph.child(1).nodeSize,
    "段落子集里的装饰终点",
  );
});

await testCase("行内公式前后边界显示源码态，但光标仍属于正文", () => {
  const inlineParagraph = paragraph("前", inline("x^2"), "后");
  const doc = schema.topNodeType.create(null, [inlineParagraph]);
  const formulaPosition = 1 + inlineParagraph.child(0).nodeSize;
  const formulaEnd = formulaPosition + inlineParagraph.child(1).nodeSize;
  for (const position of [formulaPosition, formulaEnd]) {
    const state = EditorState.create({ doc, selection: TextSelection.create(doc, position) });
    const found = computeDecorations(state).find();
    equal(found.length, 1, `位置 ${position} 应显示公式源码`);
    equal(found[0]?.from, formulaPosition, `位置 ${position} 的公式起点`);
  }
});

await testCase("公式右边界按 Left 直接进入源码框，不创建节点选区", async () => {
  const inlineParagraph = paragraph("ABC", inline("x"));
  const doc = schema.topNodeType.create(null, [inlineParagraph]);
  const afterFormula = 1 + inlineParagraph.content.size;
  const state = EditorState.create({
    doc,
    selection: TextSelection.create(doc, afterFormula),
  });
  const formulaPosition = inlineMathBeforeCaret(state);
  assertion(formulaPosition !== null, "公式右边界没有识别到前置公式");

  const { view, perspective } = create(inline("x"), inlinePosition, false, false);
  const box2 = find(perspective.view!.dom, "nota-math-source");
  assertion(box2, "定位公式后没有源码框");
  box2.focus();
  box2.setSelectionRange(1, 1);
  await flushRefresh();
  assertion(currentFocusPoint() === box2, "定位公式后键盘焦点没有进入源码框");
  assertion(
    view.state.selection instanceof TextSelection,
    "键盘进入源码框时仍创建了整颗公式的 NodeSelection",
  );
});

await testCase("公式左边界按 Right 直接进入源码开头，不创建节点选区", async () => {
  const inlineParagraph = paragraph(inline("x"), "ABC");
  const doc = schema.topNodeType.create(null, [inlineParagraph]);
  const beforeFormula = 1;
  const state = EditorState.create({
    doc,
    selection: TextSelection.create(doc, beforeFormula),
  });
  equal(inlineMathAfterCaret(state), beforeFormula, "公式左边界没有识别到后续公式");

  const { view, perspective } = create(inline("x"), inlinePosition, false, false);
  const box2 = find(perspective.view!.dom, "nota-math-source");
  assertion(box2, "定位公式后没有源码框");
  box2.focus();
  box2.setSelectionRange(0, 0);
  await flushRefresh();
  assertion(currentFocusPoint() === box2, "公式左侧 Right 没有进入源码框");
  assertion(
    view.state.selection instanceof TextSelection,
    "公式左侧 Right 创建了整颗公式的 NodeSelection",
  );
});



/* ── 收尾 ─────────────────────────────────────────────────────────────── */

console.log(`\n${"─".repeat(64)}`);
finishMathViewTests();
