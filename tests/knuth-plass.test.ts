import { Schema } from "@milkdown/kit/prose/model";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";

import { canBreakBetween, isBreakableSpace, isCjkGrapheme } from "../src/editor/knuth-plass/rules";
import { blockDecorations } from "../src/editor/knuth-plass/plugin";
import {
  buildKpItems,
  KP_FORBIDDEN_PENALTY,
  solveKp,
} from "../src/editor/knuth-plass/solver";
import type { KpItem, KpUnit } from "../src/editor/knuth-plass/types";

let pass = 0;
let fail = 0;

function testCase(name: string, body: () => void): void {
  try {
    body();
    pass += 1;
    console.log(`  PASS ${name}`);
  } catch (error) {
    fail += 1;
    console.log(`  FAIL ${name}`);
    console.log(`       ${error instanceof Error ? error.message : String(error)}`);
  }
}

function assert(condition: unknown, message: string): asserts condition {
  if (!condition) throw new Error(message);
}

function equal(actual: unknown, expected: unknown, message: string): void {
  if (actual !== expected) {
    throw new Error(`${message}: expected ${JSON.stringify(expected)}, got ${JSON.stringify(actual)}`);
  }
}

function units(
  text: string,
  width = 10,
  fontSize = 10,
  spaceWidth = 5,
): KpUnit[] {
  const result: KpUnit[] = [];
  let offset = 0;
  for (const character of Array.from(text)) {
    const whiteSpace = isBreakableSpace(character);
    result.push({
      text: character,
      from: offset,
      to: offset + character.length,
      width: whiteSpace ? spaceWidth : width,
      fontSize,
      cjk: isCjkGrapheme(character),
      whiteSpace,
      styleKey: "test",
    });
    offset += character.length;
  }
  return result;
}

function box(width: number): KpItem {
  return {
    kind: "box",
    from: 0,
    to: 0,
    width,
    stretch: 0,
    shrink: 0,
    whiteSpace: false,
    cjk: false,
    fontSize: 10,
  };
}

function glue(
  width: number,
  stretch: number,
  shrink: number,
  penalty: number,
): KpItem {
  return {
    kind: "glue",
    from: 0,
    to: 0,
    width,
    stretch,
    shrink,
    penalty,
    whiteSpace: true,
    cjk: false,
    fontSize: 10,
  };
}

testCase("CJK line-start and line-end rules block kinsoku breaks", () => {
  assert(canBreakBetween("\u4e2d", "\u6587"), "Han characters should have a break opportunity");
  assert(!canBreakBetween("\u4e2d", "\u3002"), "a closing full stop moved to the next line");
  assert(!canBreakBetween("\u201c", "\u4e2d"), "an opening quote stayed at the end of a line");
  assert(!canBreakBetween("\u4e2d", "\u00a0"), "a no-break space was split");
});

testCase("buildKpItems groups Latin words, spaces and CJK characters", () => {
  const latin = buildKpItems(units("aa bb"));
  equal(latin.length, 3, "Latin word count");
  equal(latin[0]?.kind, "box", "first Latin word");
  equal(latin[1]?.kind, "glue", "space");
  equal(latin[2]?.kind, "box", "second Latin word");
  equal(latin[0]?.width, 20, "first Latin word width");
  equal(latin[1]?.width, 5, "space width");
  assert(latin[1]?.kind === "glue", "Latin word separator must be glue");
  equal(latin[1].penalty, 0, "ordinary spaces should use the neutral penalty");

  const cjk = buildKpItems(units("\u4e2d\u6587"));
  equal(cjk.length, 3, "CJK break items");
  equal(cjk[1]?.kind, "glue", "a zero-width CJK break opportunity is missing");
  equal(cjk[1]?.width, 0, "CJK break glue should be zero width");
  assert(cjk[1]?.kind === "glue", "CJK break opportunity must be glue");
  equal(cjk[1].penalty, 0, "legal CJK breaks should use the neutral penalty");
});

testCase("forbidden and soft penalties control available breakpoints", () => {
  const blocked = buildKpItems(units("a ?"));
  const blockedGlue = blocked.find((item) => item.kind === "glue");
  assert(blockedGlue?.kind === "glue", "the space before punctuation must remain glue");
  equal(
    blockedGlue.penalty,
    KP_FORBIDDEN_PENALTY,
    "a line-start punctuation guard should become a forbidden penalty",
  );

  const items: KpItem[] = [
    box(10),
    glue(20, 10, 6.67, 0),
    box(10),
    glue(10, 5, 3.33, 0),
    box(10),
    glue(20, 10, 6.67, 0),
    box(10),
    glue(10, 5, 3.33, 0),
    box(10),
  ];
  const neutral = solveKp(items, 60, 0, "justify");
  assert(neutral, "neutral penalty case should be solvable");
  equal(neutral.lines[0]?.end, 5, "the zero-penalty plan should take the natural break");

  const penalized = items.map((item, index) =>
    index === 5 && item.kind === "glue" ? { ...item, penalty: 1_000 } : item,
  );
  const discouraged = solveKp(penalized, 60, 0, "justify");
  assert(discouraged, "penalized case should be solvable");
  equal(
    discouraged.lines[0]?.end,
    3,
    "a large positive penalty should make the solver prefer the earlier break",
  );

  const encouraged = items.map((item, index) =>
    index === 3 && item.kind === "glue" ? { ...item, penalty: -1_000 } : item,
  );
  const negative = solveKp(encouraged, 60, 0, "justify");
  assert(negative, "negative penalty case should be solvable");
  equal(
    negative.lines[0]?.end,
    3,
    "a negative penalty should make an otherwise worse break preferable",
  );

  const forbidden = items.map((item, index) =>
    index === 5 && item.kind === "glue"
      ? { ...item, penalty: KP_FORBIDDEN_PENALTY }
      : item,
  );
  const blockedPlan = solveKp(forbidden, 60, 0, "justify");
  assert(blockedPlan, "forbidden-penalty case should still find another break");
  equal(
    blockedPlan.lines[0]?.end,
    3,
    "a penalty at the forbidden threshold must remove the breakpoint",
  );
});

testCase("kinsoku punctuation remains with the preceding character", () => {
  const items = buildKpItems(units("\u4e2d\u3002\u6587"));
  const breakable = items
    .map((item, index) => ({ item, index }))
    .filter(
      ({ item }) =>
        item.kind === "glue" && item.penalty < KP_FORBIDDEN_PENALTY,
    );
  equal(breakable.length, 1, "only one legal break is available after the full stop");
  equal(breakable[0]?.index, 2, "the legal break should follow the punctuation");
  const plan = solveKp(items, 22, 0, "ragged");
  assert(plan, "the paragraph should be solvable");
  assert(plan.lines.length >= 2, "the paragraph should wrap");
  const secondStart = plan.items[plan.lines[1]!.start];
  equal(secondStart?.from, 2, "the second line must not start with punctuation");
});

testCase("justification distributes slack and leaves the final line ragged", () => {
  const items = buildKpItems(units("aa bb cc dd"));
  const plan = solveKp(items, 46, 0, "justify");
  assert(plan, "paragraph should have a solution");
  equal(plan.lines.length, 2, "expected two lines");
  const first = plan.lines[0]!;
  const second = plan.lines[1]!;
  assert(!first.final && second.final, "only the last line is final");
  assert(first.adjustments.size > 0, "justified first line has no adjustments");
  let total = first.naturalWidth;
  for (const adjustment of first.adjustments.values()) total += adjustment;
  assert(Math.abs(total - first.width) < 0.01, "justification did not fill the line");
  equal(second.adjustments.size, 0, "final line should not be stretched");
});

testCase("ragged line breaking respects the maximum width", () => {
  const items = buildKpItems(units("aa bb cc dd"));
  const plan = solveKp(items, 46, 0, "ragged");
  assert(plan, "ragged paragraph should have a solution");
  for (const line of plan.lines) {
    assert(line.naturalWidth <= line.width + 0.01, "ragged line overflowed its column");
  }
});

testCase("an unbreakable word that is too wide falls back instead of breaking inside it", () => {
  const items = buildKpItems(units("aaaaaaaa", 10));
  equal(solveKp(items, 30, 0, "ragged"), null, "an overwide word must report no solution");
});

testCase("an empty paragraph is a valid empty plan", () => {
  const plan = solveKp([], 200, 0, "ragged");
  assert(plan, "empty plan should exist");
  equal(plan.items.length, 0, "empty plan should have no items");
  equal(plan.lines.length, 0, "empty plan should have no lines");
});

testCase("removing one paragraph never removes its neighbor's node decoration", () => {
  const schema = new Schema({
    nodes: {
      doc: { content: "block+" },
      paragraph: { group: "block", content: "inline*" },
      text: { group: "inline" },
    },
  });
  const doc = schema.node("doc", null, [
    schema.node("paragraph", null, schema.text("abc")),
    schema.node("paragraph", null, schema.text("def")),
  ]);
  const set = DecorationSet.create(doc, [
    Decoration.node(0, 5, { class: "first" }, { notaKp: true }),
    Decoration.widget(3, () => ({}) as never, { notaKp: true }),
    Decoration.node(5, 10, { class: "second" }, { notaKp: true }),
    Decoration.widget(8, () => ({}) as never, { notaKp: true }),
  ]);
  equal(blockDecorations(set, 0, 5).length, 2, "first block lost its own decorations");
  equal(blockDecorations(set, 5, 10).length, 2, "second block lost its own decorations");
  const second = blockDecorations(set, 5, 10);
  assert(
    second.every((item) => item.from >= 5),
    "the second block removal included the first paragraph's boundary decoration",
  );
});

console.log(`\n${pass} passed, ${fail} failed`);
if (fail > 0) process.exitCode = 1;
