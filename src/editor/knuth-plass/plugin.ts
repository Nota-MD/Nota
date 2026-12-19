import type { Node as PMNode } from "@milkdown/kit/prose/model";
import { Plugin, PluginKey, type EditorState } from "@milkdown/kit/prose/state";
import {
  Decoration,
  DecorationSet,
  type EditorView,
} from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

import { measureParagraph } from "./measure";
import { buildKpItems, solveKp } from "./solver";
import type { KpPlan } from "./types";

const kpKey = new PluginKey<KpState>("nota-knuth-plass");
const kpSetMeta = "nota-knuth-plass-set";

interface KpState {
  enabled: boolean;
  decorations: DecorationSet;
}

interface CachedPlan {
  signature: string;
  plan: KpPlan | null;
}

const paragraphStyle =
  'white-space:pre;overflow-wrap:normal;word-break:normal;text-align:left;text-align-last:left;hyphens:none;text-wrap:nowrap;word-spacing:normal;font-kerning:none;font-variant-ligatures:none;font-feature-settings:"liga" 0,"clig" 0;';

function isKpSpec(spec: unknown): boolean {
  return typeof spec === "object" && spec !== null &&
    (spec as { notaKp?: unknown }).notaKp === true;
}

export function blockDecorations(
  set: DecorationSet,
  from: number,
  to: number,
): Decoration[] {
  return set.find(from, to, isKpSpec).filter(
    (item) =>
      (item.from === from && item.to === to) ||
      (item.from > from && item.to < to),
  );
}

function topLevelBlocks(dom: HTMLElement): HTMLElement[] {
  return Array.from(dom.children).filter((child): child is HTMLElement =>
    child instanceof HTMLElement &&
    !(child.tagName === "BR" && child.classList.contains("ProseMirror-trailingBreak")),
  );
}

function blockRange(
  blocks: readonly HTMLElement[],
  top: number,
  bottom: number,
): { start: number; end: number } {
  let low = 0;
  let high = blocks.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const box = blocks[mid]?.getBoundingClientRect();
    if (!box || box.bottom < top) low = mid + 1;
    else high = mid;
  }
  const start = low;
  low = start;
  high = blocks.length;
  while (low < high) {
    const mid = (low + high) >> 1;
    const box = blocks[mid]?.getBoundingClientRect();
    if (!box || box.top <= bottom) low = mid + 1;
    else high = mid;
  }
  return { start, end: low };
}

function quickSignature(node: PMNode, dom: HTMLElement): string {
  const style = getComputedStyle(dom);
  const width = dom.getBoundingClientRect().width;
  return [
    node.textContent.length,
    width,
    style.fontFamily,
    style.fontSize,
    style.fontWeight,
    style.fontStyle,
    style.textAlign,
    style.textIndent,
    style.lineHeight,
    style.letterSpacing,
  ].join("|");
}

class KpController {
  private enabled: boolean;
  private destroyed = false;
  private composing = false;
  private pointerDown = false;
  private frame = 0;
  private idleTimer = 0;
  private width = -1;
  private cache = new WeakMap<PMNode, CachedPlan>();
  private readonly cleanups: Array<() => void> = [];
  private resizeObserver: ResizeObserver | null = null;
  private mutationObserver: MutationObserver | null = null;
  private scroller: Element | null = null;

  constructor(
    private readonly view: EditorView,
    enabled: boolean,
  ) {
    this.enabled = enabled;
    if (!enabled) return;

    this.scroller = this.findScroller();
    this.scroller?.addEventListener("scroll", this.onScroll, { passive: true });
    window.addEventListener("resize", this.onResize, { passive: true });

    this.view.dom.addEventListener("compositionstart", this.onCompositionStart, true);
    this.view.dom.addEventListener("compositionend", this.onCompositionEnd, true);
    this.view.dom.addEventListener("pointerdown", this.onPointerDown, true);
    window.addEventListener("pointerup", this.onPointerUp, true);
    window.addEventListener("pointercancel", this.onPointerUp, true);

    if (typeof ResizeObserver !== "undefined") {
      this.resizeObserver = new ResizeObserver(() => this.onResize());
      this.resizeObserver.observe(this.view.dom);
    }

    if (typeof MutationObserver !== "undefined") {
      this.mutationObserver = new MutationObserver(() => this.invalidate());
      this.mutationObserver.observe(document.documentElement, { attributes: true });
      this.mutationObserver.observe(document.head, {
        childList: true,
        characterData: true,
        subtree: true,
      });
      const pane = this.view.dom.closest(".editor-pane");
      if (pane) this.mutationObserver.observe(pane, { attributes: true });
    }

    const fonts = document.fonts;
    if (fonts) {
      const onFonts = () => this.invalidate();
      fonts.addEventListener("loadingdone", onFonts);
      this.cleanups.push(() => fonts.removeEventListener("loadingdone", onFonts));
    }

    this.cleanups.push(
      () => this.scroller?.removeEventListener("scroll", this.onScroll),
      () => window.removeEventListener("resize", this.onResize),
      () => this.view.dom.removeEventListener("compositionstart", this.onCompositionStart, true),
      () => this.view.dom.removeEventListener("compositionend", this.onCompositionEnd, true),
      () => this.view.dom.removeEventListener("pointerdown", this.onPointerDown, true),
      () => window.removeEventListener("pointerup", this.onPointerUp, true),
      () => window.removeEventListener("pointercancel", this.onPointerUp, true),
      () => this.resizeObserver?.disconnect(),
      () => this.mutationObserver?.disconnect(),
    );

    this.schedule();
  }

  update(view: EditorView, previous: EditorState): void {
    if (!this.enabled || this.destroyed) return;
    if (view.state.doc !== previous.doc) this.schedule(120);
  }

  destroy(): void {
    this.destroyed = true;
    if (this.frame) {
      cancelAnimationFrame(this.frame);
      this.frame = 0;
    }
    if (this.idleTimer) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = 0;
    }
    for (const cleanup of this.cleanups.splice(0)) cleanup();
  }

  private findScroller(): Element | null {
    let current: HTMLElement | null = this.view.dom.parentElement;
    while (current) {
      const style = getComputedStyle(current);
      if (/^(auto|scroll)$/.test(style.overflowY) && current.scrollHeight > current.clientHeight + 1) {
        return current;
      }
      current = current.parentElement;
    }
    return null;
  }

  private onScroll = (): void => {
    this.schedule();
  };

  private onResize = (): void => {
    if (this.view.dom.clientWidth === this.width) return;
    this.invalidate();
  };

  private onCompositionStart = (): void => {
    this.composing = true;
  };

  private onCompositionEnd = (): void => {
    window.setTimeout(() => {
      this.composing = false;
      this.schedule();
    }, 0);
  };

  private onPointerDown = (event: PointerEvent): void => {
    if (event.button === 0) this.pointerDown = true;
  };

  private onPointerUp = (): void => {
    if (!this.pointerDown) return;
    this.pointerDown = false;
    this.schedule();
  };

  private invalidate(): void {
    this.cache = new WeakMap();
    this.width = -1;
    this.clearAll();
    this.schedule();
  }

  private clearAll(): void {
    const state = kpKey.getState(this.view.state);
    if (!state?.decorations) return;
    const existing = state.decorations.find(
      0,
      this.view.state.doc.content.size,
      isKpSpec,
    );
    if (existing.length === 0) return;
    this.view.dispatch(
      this.view.state.tr
        .setMeta(kpSetMeta, DecorationSet.empty)
        .setMeta("addToHistory", false),
    );
  }

  private schedule(delay = 0): void {
    if (!this.enabled || this.destroyed || this.composing || this.pointerDown) return;
    if (delay > 0) {
      if (this.frame) {
        cancelAnimationFrame(this.frame);
        this.frame = 0;
      }
      if (this.idleTimer) window.clearTimeout(this.idleTimer);
      this.idleTimer = window.setTimeout(() => {
        this.idleTimer = 0;
        this.schedule();
      }, delay);
      return;
    }
    if (this.idleTimer) {
      window.clearTimeout(this.idleTimer);
      this.idleTimer = 0;
    }
    if (this.frame) return;
    this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      this.refresh();
    });
  }

  private blockPos(dom: HTMLElement): number | null {
    try {
      for (const pos of [
        this.view.posAtDOM(dom, 0) - 1,
        this.view.posAtDOM(dom, 0),
      ]) {
        if (pos < 0) continue;
        const node = this.view.state.doc.nodeAt(pos);
        if (node && this.view.nodeDOM(pos) === dom) return pos;
      }
    } catch {
      return null;
    }
    return null;
  }

  private refresh(): void {
    if (!this.enabled || this.destroyed || this.composing || this.pointerDown) return;
    const view = this.view;
    if (view.dom.clientWidth <= 0) return;
    if (view.dom.clientWidth !== this.width) {
      this.width = view.dom.clientWidth;
      this.cache = new WeakMap();
      this.clearAll();
    }

    const scroller = this.scroller ?? this.findScroller();
    const viewport = scroller?.getBoundingClientRect();
    const top = viewport ? viewport.top - Math.max(240, viewport.height * 0.75) : -240;
    const bottom = viewport ? viewport.bottom + Math.max(240, viewport.height * 0.75) : window.innerHeight + 240;
    const blocks = topLevelBlocks(view.dom);
    const range = blockRange(blocks, top, bottom);
    let set = kpKey.getState(view.state)?.decorations ?? DecorationSet.empty;
    let changed = false;
    const doc = view.state.doc;

    for (let index = range.start; index < range.end; index += 1) {
      const dom = blocks[index];
      if (!dom) continue;
      const pos = this.blockPos(dom);
      if (pos === null) continue;
      const node = doc.nodeAt(pos);
      if (!node) continue;
      const end = pos + node.nodeSize;
      const old = blockDecorations(set, pos, end);
      if (old.length) {
        set = set.remove(old);
        changed = true;
      }

      const signature = quickSignature(node, dom);
      let cached = this.cache.get(node);
      let plan: KpPlan | null;
      if (!cached || cached.signature !== signature) {
        const measured = measureParagraph(node, dom);
        plan = measured
          ? solveKp(
              buildKpItems(measured.units),
              measured.contentWidth,
              measured.firstIndent,
              measured.alignment,
            )
          : null;
        cached = { signature, plan };
        this.cache.set(node, cached);
      } else {
        plan = cached.plan;
      }
      if (!plan || plan.lines.length <= 1) continue;
      const decorations = this.render(pos, node, plan);
      if (decorations.length > 0) {
        set = set.add(doc, decorations);
        changed = true;
      }
    }

    if (!changed || this.destroyed) return;
    view.dispatch(
      view.state.tr
        .setMeta(kpSetMeta, set)
        .setMeta("addToHistory", false),
    );
  }

  private render(start: number, node: PMNode, plan: KpPlan): Decoration[] {
    const result: Decoration[] = [];
    result.push(
      Decoration.node(
        start,
        start + node.nodeSize,
        {
          class: "nota-kp-block",
          "data-nota-kp": "ready",
          style: paragraphStyle,
        },
        { notaKp: true },
      ),
    );

    const styles = new Map<number, string[]>();
    const boxMargins = new Map<number, number>();
    const appendStyle = (index: number, property: string) => {
      const list = styles.get(index);
      if (list) list.push(property);
      else styles.set(index, [property]);
    };

    for (const line of plan.lines) {
      for (const [itemIndex, adjustment] of line.adjustments) {
        if (Math.abs(adjustment) < 0.001) continue;
        const item = plan.items[itemIndex];
        if (!item) continue;
        if (item.kind === "glue" && item.whiteSpace) {
          appendStyle(itemIndex, `margin-left:${adjustment.toFixed(3)}px;`);
        } else if (
          item.kind === "glue" &&
          item.width === 0 &&
          item.afterBox !== undefined
        ) {
          boxMargins.set(
            item.afterBox,
            (boxMargins.get(item.afterBox) ?? 0) + adjustment,
          );
        }
      }

      if (line.breakItem >= 0) {
        const breakItem = plan.items[line.breakItem];
        if (!breakItem) continue;
        if (breakItem.kind === "glue" && breakItem.whiteSpace && breakItem.width > 0) {
          appendStyle(
            line.breakItem,
            `margin-left:-${breakItem.width.toFixed(3)}px;`,
          );
        }
        const position = start + 1 + breakItem.to;
        result.push(
          Decoration.widget(
            position,
            () => {
              const span = document.createElement("span");
              span.className = "nota-kp-break";
              span.setAttribute("aria-hidden", "true");
              span.append(document.createElement("br"));
              return span;
            },
            {
              side: -1,
              relaxedSide: true,
              key: `nota-kp:${start}:${line.breakItem}:${breakItem.to}`,
              ignoreSelection: true,
              notaKp: true,
            },
          ),
        );
      }
    }

    for (const [index, margin] of boxMargins) {
      if (Math.abs(margin) < 0.001) continue;
      appendStyle(index, `margin-right:${margin.toFixed(3)}px;`);
    }

    for (const [index, properties] of styles) {
      const item = plan.items[index];
      if (!item) continue;
      const from = start + 1 + item.from;
      const to = start + 1 + item.to;
      if (to <= from) continue;
      result.push(
        Decoration.inline(
          from,
          to,
          { style: properties.join("") },
          { notaKp: true },
        ),
      );
    }
    return result;
  }
}

export function knuthPlassPlugin(enabled: boolean) {
  return $prose(
    () =>
      new Plugin<KpState>({
        key: kpKey,
        state: {
          init: () => ({ enabled, decorations: DecorationSet.empty }),
          apply(tr, previous) {
            const next = tr.getMeta(kpSetMeta) as DecorationSet | undefined;
            if (next) {
              return { enabled: previous.enabled, decorations: next };
            }
            if (!previous.enabled) {
              return { enabled: false, decorations: DecorationSet.empty };
            }
            return tr.docChanged
              ? {
                  enabled: true,
                  decorations: previous.decorations.map(tr.mapping, tr.doc),
                }
              : previous;
          },
        },
        props: {
          decorations(state) {
            return kpKey.getState(state)?.decorations ?? null;
          },
        },
        view(view) {
          const controller = new KpController(view, enabled);
          return {
            update(updateView, previous) {
              controller.update(updateView, previous);
            },
            destroy() {
              controller.destroy();
            },
          };
        },
      }),
  );
}
