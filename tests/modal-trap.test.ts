/**
 * `src/ui/useModalTrap.ts` 焦点陷阱**纯逻辑**（`陷阱落点`）的可运行测试集。
 * 2026-10-04 写，与那个文件同批落地（`docs/07` backlog 第 50 项）。
 *
 * # 跑法（不装任何包）
 *
 * ```sh
 * npx esbuild tests/modal-trap.test.ts --bundle --platform=node --format=esm \
 *   --outfile=/tmp/nota-测试/modal-trap.mjs
 * node /tmp/nota-测试/modal-trap.mjs
 * ```
 *
 * # 这份测试盯的是什么
 *
 * 两道闸里**纯的那一半**（Tab 首尾互跳怎么算）。判定的边界情形正是最容易
 * 写错的地方——与 `useMenuRovingFocus.ts` 把 `findNextEnabled` 拎出来是
 * 同一个理由：
 *
 * - 面板里**一个格子都没有**：按了等于没按（拦下但不挪）；
 * - 焦点**在面板外**（`null`、容器自己、页面里别的东西）：一律拉回
 *   第一格（Tab）／最后一格（Shift+Tab）——这是"焦点先跑出去再被拽回"
 *   那条路的入口，不接住它键盘用户就没法走动；
 * - 首尾**两个方向都夹住**：只拦一个方向，另一个照样漏（第 50 项的原话）；
 * - 焦点在中间：**自然移动**——不拦。拦了就得自己实现一遍整条漫游。
 *
 * # ⚠️ 这份测试**证明不了**什么
 *
 * - **钩子真的挂上监听、真的 focus 了那个格子**没验：那要真 DOM ＋ 真
 *   事件循环（本仓没有 jsdom，`可聚焦` 的 `offsetParent` 过滤也没有）。
 *   接线本身由 `npx tsc --noEmit` 与开窗目检兜着（`docs/06` §5 的本批那格）。
 * - **`可聚焦` 的过滤规则**（藏起来的格子不算）没验：那是 DOM 查询的活。
 * - **真浏览器里 Tab 的默认行为**（焦点挪到下一个可聚焦元素）没验——
 *   这里验的是"该不该拦、拦下后送到哪儿"。
 */

import { readFileSync } from "node:fs";

/* ── 最小工装（与 `toc.test.ts` 同一套，本仓没有测试框架）──────────────── */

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
    console.log(`  ✘ ${name}`);
    console.log(`      ${e instanceof Error ? e.message : String(e)}`);
  }
}

function equal(actual: unknown, expected: unknown, description: string): void {
  const a = JSON.stringify(actual);
  const b = JSON.stringify(expected);
  if (a !== b) throw new Error(`${description}：期望 ${b}，实际 ${a}`);
}

function assertValue(value: boolean, description: string): void {
  if (!value) throw new Error(description);
}

/** 假格子：`陷阱落点` 只比较身份、读不出别的，一个普通对象就够了。 */
function cell(i: number): HTMLElement {
  return { id: `格${i}` } as unknown as HTMLElement;
}

/* ── 被测 ─────────────────────────────────────────────────────────────── */

import { resolveTabTrapTarget } from "../src/ui/useModalTrap";

/* ── 一、没有格子 ─────────────────────────────────────────────────────── */

group("一、面板里一个格子都没有");

testCase("Tab 与 Shift+Tab 都是「原地不动」", () => {
  equal(resolveTabTrapTarget([], null, false).action, "stay in place", "正向");
  equal(resolveTabTrapTarget([], null, true).action, "stay in place", "反向");
});

/* ── 二、焦点在面板外 ─────────────────────────────────────────────────── */

group("二、焦点在面板外（含容器自己）");

testCase("焦点为 null：Tab 拉回第一格、Shift+Tab 拉回最后一格", () => {
  const cells = [cell(0), cell(1), cell(2)];
  const determineFixed = resolveTabTrapTarget(cells, null, false);
  equal(determineFixed.action, "send to", "送回面板");
  assertValue(determineFixed.action === "send to" && determineFixed.target === cells[0], "正向送第一格");
  const reverseDetermineFixed = resolveTabTrapTarget(cells, null, true);
  assertValue(
    reverseDetermineFixed.action === "send to" &&
      reverseDetermineFixed.target === cells[2],
    "反向送最后一格",
  );
});

testCase("焦点是面板容器自己（tabIndex=-1 那颗）：按「从外面进来」算", () => {
  const container = cell(9);
  const cells = [cell(0), cell(1)];
  assertValue(resolveTabTrapTarget(cells, container, false).action === "send to", "容器不在格子里");
});

testCase("焦点在页面里别的东西上：拉回", () => {
  const cells = [cell(0), cell(1)];
  const externalSurface = cell(7);
  assertValue(resolveTabTrapTarget(cells, externalSurface, false).action === "send to", "正向外人送回");
  assertValue(resolveTabTrapTarget(cells, externalSurface, true).action === "send to", "反向外人送回");
});

/* ── 三、首尾互跳 ─────────────────────────────────────────────────────── */

group("三、首尾互跳（两个方向都夹住）");

testCase("第一格 Shift+Tab → 最后一格", () => {
  const cells = [cell(0), cell(1), cell(2)];
  const determineFixed = resolveTabTrapTarget(cells, cells[0]!, true);
  equal(determineFixed.action, "send to", "绕到尾部");
  assertValue(determineFixed.action === "send to" && determineFixed.target === cells[2]!, "目标就是最后一格");
});

testCase("最后一格 Tab → 第一格", () => {
  const cells = [cell(0), cell(1), cell(2)];
  const determineFixed = resolveTabTrapTarget(cells, cells[2]!, false);
  equal(determineFixed.action, "send to", "绕回头部");
  assertValue(determineFixed.action === "send to" && determineFixed.target === cells[0]!, "目标就是第一格");
});

testCase("只有一颗格子：两个方向都送回它自己", () => {
  const cells = [cell(0)];
  assertValue(resolveTabTrapTarget(cells, cells[0]!, false).action === "send to", "正向");
  assertValue(resolveTabTrapTarget(cells, cells[0]!, true).action === "send to", "反向");
});

/* ── 四、格子中间 ─────────────────────────────────────────────────────── */

group("四、格子中间：自然移动（不拦）");

testCase("中间的格子往两个方向都让浏览器自己挪", () => {
  const cells = [cell(0), cell(1), cell(2)];
  equal(resolveTabTrapTarget(cells, cells[1]!, false).action, "natural motion", "正向");
  equal(resolveTabTrapTarget(cells, cells[1]!, true).action, "natural motion", "反向");
});

testCase("第一格按 Tab（还有下一格）也是自然移动", () => {
  const cells = [cell(0), cell(1)];
  equal(resolveTabTrapTarget(cells, cells[0]!, false).action, "natural motion", "首格正向不该绕");
});

testCase("prompt and confirm dialogs declare themselves as top modal layers", () => {
  for (const file of ["src/ui/PromptDialog.tsx", "src/ui/ConfirmDialog.tsx"]) {
    assertValue(
      readFileSync(file, "utf8").includes('data-modal-layer="true"'),
      `${file} can be focus-trapped by a lower settings dialog`,
    );
  }
});

/* ── 收尾 ─────────────────────────────────────────────────────────────── */

console.log(`\n${"═".repeat(56)}`);
console.log(`通过 ${passed}，失败 ${failure}`);
if (failure > 0) {
  console.log(`失败清单：\n  ${failureList.join("\n  ")}`);
  process.exit(1);
}
