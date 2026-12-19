import { canBreakBetween } from "./rules";
import type {
  KpAlignment,
  KpItem,
  KpLine,
  KpPlan,
  KpUnit,
} from "./types";

const EPSILON = 0.001;
const MAX_RATIO = 3;
const MAX_ITEMS = 6_000;
const MAX_CANDIDATES = 160_000;
const MAX_ACTIVE = 512;
export const KP_FORBIDDEN_PENALTY = 10_000;
const LINE_PENALTY = 10;
const ADJACENT_FITNESS_DEMERITS = 10_000;
// Keep the previous short-last-line preference relative to line demerits.
const SHORT_FINAL_LINE_DEMERITS = 100_000;

interface RawLine {
  start: number;
  end: number;
  breakItem: number;
  width: number;
  naturalWidth: number;
  ratio: number;
  final: boolean;
  adjust: boolean;
}

interface State {
  pos: number;
  lineCount: number;
  fitness: number;
  demerits: number;
  previous: State | null;
  line: RawLine | null;
}

function zeroGlue(
  at: number,
  fontSize: number,
  afterBox: number,
): KpItem {
  return {
    kind: "glue",
    from: at,
    to: at,
    width: 0,
    stretch: fontSize * 0.12,
    shrink: fontSize * 0.04,
    penalty: 0,
    whiteSpace: false,
    cjk: true,
    fontSize,
    afterBox,
  };
}

export function buildKpItems(units: readonly KpUnit[]): KpItem[] {
  const items: KpItem[] = [];
  let index = 0;
  let previousNonSpace: KpUnit | null = null;
  let lastBox = -1;

  while (index < units.length) {
    const unit = units[index];
    if (!unit) break;

    if (unit.whiteSpace) {
      const from = unit.from;
      let to = unit.to;
      let width = 0;
      while (index < units.length && units[index]?.whiteSpace) {
        const space = units[index];
        if (!space) break;
        width += space.width;
        to = space.to;
        index += 1;
      }
      const next = units[index] ?? null;
      const legal =
        previousNonSpace !== null &&
        next !== null &&
        canBreakBetween(previousNonSpace.text, next.text);
      items.push({
        kind: "glue",
        from,
        to,
        width,
        stretch: width * 0.5,
        shrink: width / 3,
        penalty: legal ? 0 : KP_FORBIDDEN_PENALTY,
        whiteSpace: true,
        cjk: false,
        fontSize: unit.fontSize,
      });
      continue;
    }

    if (unit.cjk) {
      items.push({
        kind: "box",
        from: unit.from,
        to: unit.to,
        width: unit.width,
        stretch: 0,
        shrink: 0,
        whiteSpace: false,
        cjk: true,
        fontSize: unit.fontSize,
      });
      lastBox = items.length - 1;
      previousNonSpace = unit;
      index += 1;
      const next = units[index];
      if (next && !next.whiteSpace && canBreakBetween(unit.text, next.text)) {
        items.push(zeroGlue(unit.to, unit.fontSize, lastBox));
      }
      continue;
    }

    const first = unit;
    let from = first.from;
    let to = first.to;
    let width = first.width;
    let fontSize = first.fontSize;
    let lastUnit = first;
    const styleKey = first.styleKey;
    index += 1;
    while (index < units.length) {
      const next = units[index];
      if (!next || next.whiteSpace || next.cjk || next.styleKey !== styleKey) break;
      width += next.width;
      to = next.to;
      fontSize = next.fontSize;
      lastUnit = next;
      index += 1;
    }
    items.push({
      kind: "box",
      from,
      to,
      width,
      stretch: 0,
      shrink: 0,
      whiteSpace: false,
      cjk: false,
      fontSize,
    });
    lastBox = items.length - 1;
    previousNonSpace = lastUnit;
    const next = units[index];
    if (next && next.cjk && canBreakBetween(lastUnit.text, next.text)) {
      items.push(zeroGlue(to, fontSize, lastBox));
    }
  }

  return items;
}

export function solveKp(
  items: readonly KpItem[],
  contentWidth: number,
  firstIndent = 0,
  alignment: KpAlignment = "justify",
): KpPlan | null {
  if (!Number.isFinite(contentWidth) || contentWidth <= 0) return null;
  if (items.length > MAX_ITEMS) return null;
  if (items.length === 0) {
    return {
      items: [],
      lines: [],
      alignment,
      contentWidth,
      firstIndent: Math.max(0, firstIndent),
    };
  }
  const indent = Math.max(0, firstIndent);
  if (indent >= contentWidth) return null;

  const count = items.length;
  const prefixWidth = new Float64Array(count + 1);
  const prefixStretch = new Float64Array(count + 1);
  const prefixShrink = new Float64Array(count + 1);
  for (let index = 0; index < count; index += 1) {
    const item = items[index];
    if (!item) continue;
    prefixWidth[index + 1] = prefixWidth[index]! + item.width;
    prefixStretch[index + 1] = prefixStretch[index]! + item.stretch;
    prefixShrink[index + 1] = prefixShrink[index]! + item.shrink;
  }

  const breakpoints: Array<{ index: number; penalty: number }> = [];
  for (let index = 1; index < count; index += 1) {
    const item = items[index];
    if (
      item?.kind === "glue" &&
      Number.isFinite(item.penalty) &&
      item.penalty < KP_FORBIDDEN_PENALTY
    ) {
      breakpoints.push({ index, penalty: item.penalty });
    }
  }
  breakpoints.push({ index: count, penalty: 0 });

  let active = new Map<string, State>();
  active.set("0:1", {
    pos: 0,
    lineCount: 0,
    fitness: 1,
    demerits: 0,
    previous: null,
    line: null,
  });
  let bestFinal: State | null = null;
  let candidates = 0;

  for (const breakpoint of breakpoints) {
    const breakIndex = breakpoint.index;
    const final = breakIndex === count;
    const next = new Map<string, State>();

    for (const state of active.values()) {
      if (state.pos >= breakIndex) continue;
      candidates += 1;
      if (candidates > MAX_CANDIDATES) return null;

      const naturalWidth =
        prefixWidth[breakIndex]! - prefixWidth[state.pos]!;
      const stretch =
        prefixStretch[breakIndex]! - prefixStretch[state.pos]!;
      const shrink =
        prefixShrink[breakIndex]! - prefixShrink[state.pos]!;
      const width =
        contentWidth - (state.lineCount === 0 ? indent : 0);
      if (width <= 0) continue;

      let ratio = 0;
      let badness = 0;
      let adjust = alignment === "justify" && !final;
      const delta = width - naturalWidth;

      if (naturalWidth > width + EPSILON) {
        if (alignment === "ragged" || shrink <= EPSILON) continue;
        ratio = delta / shrink;
        if (ratio < -1 - EPSILON) continue;
        badness = Math.min(10_000, 100 * Math.pow(Math.abs(ratio), 3));
      } else if (final || alignment === "ragged") {
        ratio = 0;
        badness = final
          ? 0
          : Math.min(10_000, 100 * Math.pow(Math.max(0, delta) / width, 2));
        adjust = false;
      } else if (stretch <= EPSILON || delta / stretch > MAX_RATIO) {
        ratio = 0;
        badness = 10_000;
        adjust = false;
      } else {
        ratio = delta / stretch;
        badness = Math.min(10_000, 100 * Math.pow(ratio, 3));
      }

      const fitness = ratio < -0.5 ? 0 : ratio <= 0.5 ? 1 : ratio <= 1 ? 2 : 3;
      const penalty = final ? 0 : breakpoint.penalty;
      const penaltyPower = penalty * penalty;
      let demerits = Math.pow(LINE_PENALTY + badness, 2) +
        (penalty >= 0 ? penaltyPower : -penaltyPower);
      if (Math.abs(fitness - state.fitness) > 1) {
        demerits += ADJACENT_FITNESS_DEMERITS;
      }
      if (final && state.lineCount > 0 && naturalWidth < width * 0.18) {
        demerits += SHORT_FINAL_LINE_DEMERITS;
      }
      const total = state.demerits + demerits;
      const line: RawLine = {
        start: state.pos,
        end: breakIndex,
        breakItem: final ? -1 : breakIndex,
        width,
        naturalWidth,
        ratio,
        final,
        adjust,
      };
      const created: State = {
        pos: final ? count : breakIndex + 1,
        lineCount: state.lineCount + 1,
        fitness,
        demerits: total,
        previous: state,
        line,
      };

      if (final) {
        if (!bestFinal || created.demerits < bestFinal.demerits) {
          bestFinal = created;
        }
        continue;
      }

      const key = `${created.pos}:${created.fitness}`;
      const existing = next.get(key);
      if (!existing || created.demerits < existing.demerits) {
        next.set(key, created);
      }
    }

    for (const [key, state] of active) {
      const naturalWidth =
        prefixWidth[breakIndex]! - prefixWidth[state.pos]!;
      const shrink =
        prefixShrink[breakIndex]! - prefixShrink[state.pos]!;
      if (naturalWidth - shrink > contentWidth + EPSILON) active.delete(key);
    }
    if (active.size > MAX_ACTIVE) {
      active = new Map(
        [...active.entries()]
          .sort((left, right) => left[1].demerits - right[1].demerits)
          .slice(0, MAX_ACTIVE),
      );
    }
    for (const [key, state] of next) active.set(key, state);
    if (active.size === 0 && !final) return null;
  }

  if (!bestFinal) return null;

  const raw: RawLine[] = [];
  let cursor: State | null = bestFinal;
  while (cursor?.line) {
    raw.push(cursor.line);
    cursor = cursor.previous;
  }
  raw.reverse();

  const lines: KpLine[] = raw.map((line) => {
    const adjustments = new Map<number, number>();
    if (alignment === "justify" && !line.final && line.adjust) {
      const delta = line.width - line.naturalWidth;
      const capacity =
        delta >= 0
          ? prefixStretch[line.end]! - prefixStretch[line.start]!
          : prefixShrink[line.end]! - prefixShrink[line.start]!;
      if (Math.abs(delta) > EPSILON && capacity > EPSILON) {
        for (let index = line.start; index < line.end; index += 1) {
          const item = items[index];
          if (!item || item.kind !== "glue") continue;
          const itemCapacity = delta >= 0 ? item.stretch : item.shrink;
          if (itemCapacity > 0) {
            adjustments.set(index, delta * (itemCapacity / capacity));
          }
        }
      }
    }
    return {
      start: line.start,
      end: line.end,
      breakItem: line.breakItem,
      width: line.width,
      naturalWidth: line.naturalWidth,
      ratio: line.ratio,
      final: line.final,
      adjustments,
    };
  });

  return {
    items,
    lines,
    alignment,
    contentWidth,
    firstIndent: indent,
  };
}
