const layoutPulseMs = 280;
const trackedRootAttributes = [
  "class",
  "style",
  "data-page-margin",
  "data-editor-font-size",
  "data-code-line-numbers",
  "data-code-wrap",
  "data-ui-mode",
  "data-ui-style",
  "data-focus-dim",
];

function closestElement(root: HTMLElement, selector: string): Element | null {
  return root.closest(selector);
}

/**
 * Follow viewport shifts that do not resize the editor DOM itself.
 *
 * Sidebar and dock toggles animate the editor margin, so fixed-position caret
 * coordinates change even when a centered document column keeps the same
 * width. A short frame pulse covers the full transition in every engine.
 */
export function watchCaretLayout(
  root: HTMLElement,
  onChange: () => void,
): () => void {
  const doc = root.ownerDocument;
  const win = doc.defaultView;
  if (!win) return () => undefined;

  let stopped = false;
  let frame = 0;
  let pulseUntil = 0;

  const tick = () => {
    frame = 0;
    if (stopped || !root.isConnected) return;
    onChange();
    if (performance.now() < pulseUntil) {
      frame = win.requestAnimationFrame(tick);
    }
  };

  const pulse = () => {
    if (stopped || !root.isConnected) return;
    pulseUntil = Math.max(pulseUntil, performance.now() + layoutPulseMs);
    if (frame) return;
    onChange();
    frame = win.requestAnimationFrame(tick);
  };

  const ResizeObserverClass =
    typeof ResizeObserver === "undefined" ? null : ResizeObserver;
  const observedSizes = new Map<Element, string>();
  const resizeObserver = ResizeObserverClass
    ? new ResizeObserverClass((entries) => {
        let changed = false;
        for (const entry of entries) {
          const size = `${entry.contentRect.width}x${entry.contentRect.height}`;
          const previous = observedSizes.get(entry.target);
          observedSizes.set(entry.target, size);
          if (previous !== undefined && previous !== size) changed = true;
        }
        if (changed) pulse();
      })
    : null;
  const resizeTargets = new Set<Element>();
  for (const selector of [".app-body", ".app-main", ".editor-pane"]) {
    const target = closestElement(root, selector);
    if (target) resizeTargets.add(target);
  }
  if (resizeTargets.size === 0) resizeTargets.add(root);
  for (const target of resizeTargets) resizeObserver?.observe(target);

  const attributeObserver = new MutationObserver(pulse);
  attributeObserver.observe(doc.documentElement, {
    attributes: true,
    attributeFilter: trackedRootAttributes,
  });
  if (doc.body) {
    attributeObserver.observe(doc.body, {
      attributes: true,
      attributeFilter: ["class", "style"],
    });
  }
  const appBody = closestElement(root, ".app-body");
  if (appBody) {
    attributeObserver.observe(appBody, {
      attributes: true,
      attributeFilter: [
        "class",
        "style",
        "data-sidebar-open",
        "data-dock-open",
      ],
    });
  }
  const appMain = closestElement(root, ".app-main");
  if (appMain) {
    attributeObserver.observe(appMain, {
      attributes: true,
      attributeFilter: ["class", "style"],
    });
  }

  const onTransition = (event: Event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    // Only the editor margin transition moves existing caret coordinates.
    // Transitions inside the editor (focus opacity, syntax surfaces, and
    // embedded editors) must not turn the next caret move into a hard jump.
    if (target !== appMain) return;
    pulse();
  };

  win.addEventListener("resize", pulse);
  win.visualViewport?.addEventListener("resize", pulse);
  doc.addEventListener("transitionrun", onTransition, true);
  doc.addEventListener("transitionstart", onTransition, true);
  doc.addEventListener("transitionend", onTransition, true);
  doc.fonts?.addEventListener("loadingdone", pulse);

  return () => {
    stopped = true;
    if (frame) win.cancelAnimationFrame(frame);
    frame = 0;
    resizeObserver?.disconnect();
    attributeObserver.disconnect();
    win.removeEventListener("resize", pulse);
    win.visualViewport?.removeEventListener("resize", pulse);
    doc.removeEventListener("transitionrun", onTransition, true);
    doc.removeEventListener("transitionstart", onTransition, true);
    doc.removeEventListener("transitionend", onTransition, true);
    doc.fonts?.removeEventListener("loadingdone", pulse);
  };
}
