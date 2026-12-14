import { Plugin } from "@milkdown/kit/prose/state";
import type { EditorView } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

interface AncestorLink {
  node: Node;
  parent: Node;
  previous: Node | null;
  next: Node | null;
}

function compositionAncestry(view: EditorView): AncestorLink[] {
  const selection = view.dom.ownerDocument.getSelection();
  let node: Node | null = selection?.anchorNode ?? null;
  if (node?.nodeType === Node.TEXT_NODE) node = node.parentNode;

  const links: AncestorLink[] = [];
  while (node && node !== view.dom && node.parentNode) {
    links.push({
      node,
      parent: node.parentNode,
      previous: node.previousSibling,
      next: node.nextSibling,
    });
    node = node.parentNode;
  }
  return node === view.dom ? links : [];
}

function isStandIn(child: Node, original: Node): boolean {
  if ((child as { pmViewDesc?: unknown }).pmViewDesc) return false;
  return (
    child.nodeName === "BR" ||
    (child.nodeType === Node.TEXT_NODE && !child.textContent) ||
    (child.nodeName === original.nodeName && !child.textContent)
  );
}

function reattach({ node, parent, previous, next }: AncestorLink): void {
  const hasPrevious = previous === null || previous.parentNode === parent;
  const hasNext = next === null || next.parentNode === parent;
  if (!hasPrevious && !hasNext) return;

  const afterPrevious = () => (previous ? previous.nextSibling : parent.firstChild);
  const gap: Node[] = [];
  if (hasPrevious && hasNext) {
    for (let child = afterPrevious(); child && child !== next; child = child.nextSibling) {
      gap.push(child);
    }
  } else {
    const beside = hasPrevious
      ? afterPrevious()
      : next
        ? next.previousSibling
        : parent.lastChild;
    if (beside) gap.push(beside);
  }
  for (const child of gap) {
    if (isStandIn(child, node)) parent.removeChild(child);
  }
  parent.insertBefore(node, hasNext ? next : afterPrevious());
}

function restorePrunedComposition(view: EditorView, links: AncestorLink[]): void {
  const block = links[0]?.node;
  if (!block || block.isConnected) return;

  for (let index = links.length - 1; index >= 0; index -= 1) {
    const link = links[index];
    if (link && link.node.parentNode !== link.parent) reattach(link);
  }

  for (const { node, previous, next } of links) {
    const before = node.previousSibling;
    if (before && before !== previous && before.nodeName === "BR" && isStandIn(before, node)) {
      before.remove();
    }
    const after = node.nextSibling;
    if (after && after !== next && after.nodeName === "BR" && isStandIn(after, node)) {
      after.remove();
    }
  }
  if (!block.isConnected) return;

  (block as Element).replaceChildren(document.createElement("br"));
  view.dom.ownerDocument.getSelection()?.collapse(block, 0);
}

/**
 * WebKit commits an IME preedit as deleteCompositionText followed by an
 * insert. If the delete removes the empty textblock that owns the composition,
 * restoring it before the insert keeps the committed text in the same line.
 */
export const compositionPruneGuard = $prose(
  () =>
    new Plugin({
      view(view) {
        let links: AncestorLink[] = [];
        const beforeInput = (rawEvent: Event) => {
          const event = rawEvent as InputEvent;
          if (
            event.inputType === "deleteCompositionText" &&
            view.dom.contains(event.target as Node)
          ) {
            links = compositionAncestry(view);
          }
        };
        const input = (rawEvent: Event) => {
          const event = rawEvent as InputEvent;
          if (event.inputType !== "deleteCompositionText") return;
          restorePrunedComposition(view, links);
          links = [];
        };
        const win = view.dom.ownerDocument.defaultView ?? window;
        win.addEventListener("beforeinput", beforeInput, true);
        win.addEventListener("input", input, true);
        return {
          destroy() {
            win.removeEventListener("beforeinput", beforeInput, true);
            win.removeEventListener("input", input, true);
          },
        };
      },
    }),
);

const webKit =
  typeof navigator !== "undefined" &&
  /AppleWebKit/.test(navigator.userAgent);

interface ViewInput {
  input?: {
    composing?: boolean;
    compositionEndedAt?: number;
  };
}

const modifierKeys = new Set([
  "Shift",
  "Control",
  "Alt",
  "Meta",
  "CapsLock",
]);

const compositionInputTypes = new Set([
  "insertCompositionText",
  "deleteCompositionText",
  "insertFromComposition",
]);

function viewInput(view: EditorView): ViewInput["input"] {
  return (view as unknown as ViewInput).input;
}

/**
 * WebKit can omit compositionend when the input method switches mode or the
 * editor loses focus. ProseMirror then keeps `view.composing` set and ignores
 * ordinary keyboard input indefinitely. Ordinary key and input events are
 * proof that the stale composition has ended, so clear the private flag
 * before ProseMirror handles the event.
 *
 * A synthetic compositionend resets companion plugins such as Safari's IME
 * span and the caret overlay. ProseMirror's own compositionend handler is a
 * no-op because `view.composing` has already been cleared.
 */
function releaseStaleComposition(view: EditorView): boolean {
  const input = viewInput(view);
  if (!input?.composing) return false;
  input.composing = false;
  input.compositionEndedAt = -2e8;
  const win = view.dom.ownerDocument.defaultView;
  const EventConstructor = win?.CompositionEvent ?? globalThis.CompositionEvent;
  if (EventConstructor) {
    view.dom.dispatchEvent(
      new EventConstructor("compositionend", { bubbles: true, data: "" }),
    );
  }
  return true;
}

function clearCompositionGrace(view: EditorView): void {
  const input = viewInput(view);
  if (input?.compositionEndedAt !== undefined) {
    input.compositionEndedAt = -2e8;
  }
}

function ordinaryKeydown(event: KeyboardEvent): boolean {
  if (event.isComposing || event.key === "Process" || event.key === "Unidentified") {
    return false;
  }
  if (!event.key || modifierKeys.has(event.key)) return false;
  return true;
}

function printableKeydown(event: KeyboardEvent): boolean {
  return (
    !event.ctrlKey &&
    !event.metaKey &&
    !event.altKey &&
    event.key.length === 1 &&
    event.key !== "Process" &&
    event.key !== "Unidentified"
  );
}

function ordinaryInput(rawEvent: Event): boolean {
  const event = rawEvent as InputEvent;
  if (!event.inputType || compositionInputTypes.has(event.inputType)) return false;
  if (event.inputType === "insertText") return true;
  if (event.isComposing) return false;
  return true;
}

/**
 * ProseMirror applies Safari's post-composition key grace period to every
 * WebKit engine. After the user commits IME text and immediately switches to
 * English, the first ordinary key can otherwise be swallowed. A missed
 * compositionend can also leave ProseMirror believing composition is still
 * active, which swallows all later ordinary keys. Real keys and text input
 * clear that stale state; events still owned by the IME are left untouched.
 */
export const webkitImeKeyGuard = $prose(
  () =>
    new Plugin({
      view(view) {
        if (!webKit) return {};
        const keydown = (event: KeyboardEvent) => {
          if (view.composing) {
            if (!ordinaryKeydown(event)) return;
            releaseStaleComposition(view);
            return;
          }
          if (printableKeydown(event) || ordinaryKeydown(event)) {
            clearCompositionGrace(view);
          }
        };
        const beforeinput = (event: Event) => {
          if (!ordinaryInput(event)) return;
          if (view.composing) releaseStaleComposition(view);
          else clearCompositionGrace(view);
        };
        const blur = (event: FocusEvent) => {
          if (!view.composing) return;
          const next = event.relatedTarget;
          if (next instanceof Node && view.dom.contains(next)) return;
          releaseStaleComposition(view);
        };
        view.dom.addEventListener("keydown", keydown, true);
        view.dom.addEventListener("beforeinput", beforeinput, true);
        view.dom.addEventListener("blur", blur, true);
        return {
          destroy() {
            view.dom.removeEventListener("keydown", keydown, true);
            view.dom.removeEventListener("beforeinput", beforeinput, true);
            view.dom.removeEventListener("blur", blur, true);
          },
        };
      },
    }),
);
