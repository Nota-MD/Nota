import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type FormEvent,
  type KeyboardEvent,
} from "react";
import { createPortal, flushSync } from "react-dom";

import { api, type Settings } from "@/bridge/ipc";
import {
  findTranslationSources,
  placeholderError,
  setDevTranslations,
  translationForSource,
  translationForSourceIn,
  useT,
} from "@/i18n";
import { useLanguageDev } from "@/ui/useLanguageDev";

const HOLD_MS = 700;
const CANCEL_DISTANCE = 6;
const ignoredSelector = [
  "select",
  ".nota-language-dev-input",
  "[contenteditable='true']",
  "[contenteditable='plaintext-only']",
  ".ProseMirror",
  ".cm-editor",
  ".editor-mount",
].join(",");

function translatableElementText(element: Element): string {
  if (
    element instanceof HTMLInputElement ||
    element instanceof HTMLTextAreaElement
  ) {
    return element.value ? "" : element.placeholder.trim();
  }
  return (element as HTMLElement).innerText?.trim() ?? "";
}

interface HoldState {
  left: number;
  top: number;
  width: number;
}

interface EditorState {
  element: Element;
  restoreFocus: HTMLElement | null;
  autoFocus: boolean;
  sources: string[];
  source: string;
  value: string;
  history: string[];
  historyIndex: number;
  left: number;
  top: number;
  width: number;
  font: CSSProperties;
}

const MAX_EDIT_HISTORY = 200;

function withHistory(editor: EditorState, value: string): EditorState {
  if (value === editor.value) return editor;
  const history = editor.history.slice(0, editor.historyIndex + 1);
  history.push(value);
  if (history.length > MAX_EDIT_HISTORY) history.shift();
  return {
    ...editor,
    value,
    history,
    historyIndex: history.length - 1,
  };
}

export function LanguageDevLayer({
  settings,
  reportError,
}: {
  settings: Settings | null;
  reportError: (message: string) => void;
}) {
  const baseLanguage = useLanguageDev(settings, reportError);
  const t = useT();
  const [hold, setHold] = useState<HoldState | null>(null);
  const [editors, setEditors] = useState<EditorState[]>([]);
  const editor = editors.at(-1) ?? null;
  const timer = useRef<number | null>(null);
  const start = useRef({ x: 0, y: 0 });
  const target = useRef<{
    element: Element;
    sources: string[];
    source: string;
  } | null>(null);
  const suppressClick = useRef(false);
  const panel = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLTextAreaElement>(null);

  const enabled = Boolean(
    settings?.general.debug_mode &&
      settings.general.language_dev_mode &&
      settings.general.language === "dev",
  );

  useEffect(() => {
    if (!enabled) {
      setHold(null);
      setEditors([]);
      target.current = null;
    }
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return;

    const cancelHold = () => {
      if (timer.current !== null) window.clearTimeout(timer.current);
      timer.current = null;
      target.current = null;
      setHold(null);
    };

    const openTarget = (
      element: Element,
      sources: string[],
      source: string,
    ) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      const width = Math.min(
        Math.max(rect.width, 360),
        Math.min(760, Math.max(160, window.innerWidth - 16)),
      );
      const left = Math.min(
        Math.max(8, rect.left),
        Math.max(8, window.innerWidth - width - 8),
      );
      const below = rect.bottom + 8;
      const estimated = 320;
      const top =
        below + estimated <= window.innerHeight
          ? below
          : Math.max(8, rect.top - estimated - 8);
      const value = translationForSource(source);
      const nextEditor: EditorState = {
        element,
        restoreFocus:
          document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null,
        autoFocus: !element.closest(".menu-popup, .menu-sub, .menubar"),
        sources,
        source,
        value,
        history: [value],
        historyIndex: 0,
        left,
        top,
        width,
        font: {
          fontFamily: style.fontFamily,
          fontSize: style.fontSize,
          fontStyle: style.fontStyle,
          fontWeight: style.fontWeight,
          lineHeight: style.lineHeight,
          letterSpacing: style.letterSpacing,
        },
      };
      const nested = Boolean(panel.current?.contains(element));
      setEditors((current) => (nested ? [...current, nextEditor] : [nextEditor]));
      setHold(null);
      suppressClick.current = true;
    };

    const beginHold = (element: Element, sources: string[], source: string) => {
      const rect = element.getBoundingClientRect();
      target.current = { element, sources, source };
      setHold({
        left: rect.left,
        top: rect.bottom + 2,
        width: Math.max(18, Math.min(rect.width, 260)),
      });
      timer.current = window.setTimeout(() => {
        timer.current = null;
        const active = target.current;
        if (!active || !active.element.isConnected) {
          setHold(null);
          return;
        }
        openTarget(active.element, active.sources, active.source);
      }, HOLD_MS);
    };

    const onPointerDown = (event: PointerEvent) => {
      const insidePanel =
        event.target instanceof Element &&
        Boolean(event.target.closest(".nota-language-dev-ui"));
      if (insidePanel) suppressClick.current = false;
      if (
        (editor && !insidePanel) ||
        event.button !== 0 ||
        !(event.target instanceof Element) ||
        event.target.closest(".editor-pane")
      ) {
        return;
      }

      start.current = { x: event.clientX, y: event.clientY };
      let candidate: Element | null = event.target;
      for (let depth = 0; candidate && depth < 8; depth += 1) {
        if (candidate.matches(ignoredSelector) || candidate.closest(ignoredSelector)) {
          return;
        }
        const explicitSource = candidate
          .closest("[data-language-source]")
          ?.getAttribute("data-language-source")
          ?.trim();
        if (explicitSource) {
          beginHold(candidate, [explicitSource], explicitSource);
          return;
        }
        const text = translatableElementText(candidate);
        if (text && text.length <= 400) {
          const sources = findTranslationSources(text);
          if (sources.length > 0) {
            const first = sources[0];
            if (!first) return;
            beginHold(candidate, sources, first);
            return;
          }
        }
        candidate = candidate.parentElement;
      }
    };

    const onPointerMove = (event: PointerEvent) => {
      if (!target.current || timer.current === null) return;
      if (
        Math.hypot(
          event.clientX - start.current.x,
          event.clientY - start.current.y,
        ) > CANCEL_DISTANCE
      ) {
        cancelHold();
      }
    };

    const onPointerEnd = () => {
      if (timer.current !== null) cancelHold();
    };
    const onScroll = () => cancelHold();
    const onBlur = () => cancelHold();
    const onClick = (event: MouseEvent) => {
      if (!suppressClick.current) return;
      const targetNode =
        event.target instanceof Element
          ? event.target
          : event.target instanceof Node
            ? event.target.parentElement
            : null;
      if (targetNode?.closest(".nota-language-dev-ui")) return;
      suppressClick.current = false;
      event.preventDefault();
      event.stopImmediatePropagation();
    };

    window.addEventListener("pointerdown", onPointerDown, true);
    window.addEventListener("pointermove", onPointerMove, true);
    window.addEventListener("pointerup", onPointerEnd, true);
    window.addEventListener("pointercancel", onPointerEnd, true);
    window.addEventListener("scroll", onScroll, true);
    window.addEventListener("blur", onBlur);
    window.addEventListener("click", onClick, true);
    return () => {
      cancelHold();
      window.removeEventListener("pointerdown", onPointerDown, true);
      window.removeEventListener("pointermove", onPointerMove, true);
      window.removeEventListener("pointerup", onPointerEnd, true);
      window.removeEventListener("pointercancel", onPointerEnd, true);
      window.removeEventListener("scroll", onScroll, true);
      window.removeEventListener("blur", onBlur);
      window.removeEventListener("click", onClick, true);
    };
  }, [editor, enabled]);

  useEffect(() => {
    if (!editor?.autoFocus) return;
    window.setTimeout(() => {
      input.current?.focus();
      input.current?.select();
    }, 0);
  }, [editor?.source, editor?.autoFocus]);

  useLayoutEffect(() => {
    const field = input.current;
    if (!field) return;
    field.style.height = "0px";
    field.style.height = `${Math.min(240, Math.max(52, field.scrollHeight))}px`;
  }, [editor?.value, editor?.width]);

  const updateTopEditor = useCallback(
    (updater: (current: EditorState) => EditorState) => {
      setEditors((current) => {
        const top = current.at(-1);
        if (!top) return current;
        return [...current.slice(0, -1), updater(top)];
      });
    },
    [],
  );

  const finishTopEditor = useCallback(() => {
    const closing = editor;
    setEditors((current) => current.slice(0, -1));
    if (editors.length === 1 && closing?.restoreFocus?.isConnected) {
      window.setTimeout(() => closing.restoreFocus?.focus(), 0);
    }
    suppressClick.current = false;
  }, [editor, editors.length]);

  const close = finishTopEditor;

  const stepHistory = useCallback((redo: boolean) => {
    updateTopEditor((current) => {
      const nextIndex = Math.max(
        0,
        Math.min(
          current.history.length - 1,
          current.historyIndex + (redo ? 1 : -1),
        ),
      );
      if (nextIndex === current.historyIndex) return current;
      const value = current.history[nextIndex] ?? current.value;
      window.setTimeout(() => {
        input.current?.focus({ preventScroll: true });
        input.current?.setSelectionRange(value.length, value.length);
      }, 0);
      return {
        ...current,
        value,
        historyIndex: nextIndex,
      };
    });
  }, [updateTopEditor]);

  const apply = useCallback(async () => {
    if (!editor) return;
    const problem = placeholderError(editor.source, editor.value);
    if (problem) {
      reportError(problem);
      input.current?.focus();
      return;
    }
    try {
      const result = await api.languageDev.set(editor.source, editor.value);
      flushSync(() => {
        setDevTranslations(result.entries);
        finishTopEditor();
      });
    } catch (error) {
      reportError(
        t("Could not save the translation: {0}", String(error)),
      );
    }
  }, [editor, finishTopEditor, reportError, t]);

  useEffect(() => {
    if (!editor) return;
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (
        target instanceof Element &&
        target.closest(".nota-language-dev-ui")
      ) {
        return;
      }
      suppressClick.current = true;
      void apply();
    };
    document.addEventListener("pointerdown", onPointerDown, true);
    return () => document.removeEventListener("pointerdown", onPointerDown, true);
  }, [apply, editor]);

  const onEditorKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (
      !event.altKey &&
      (event.ctrlKey || event.metaKey) &&
      ["z", "y"].includes(event.key.toLowerCase())
    ) {
      event.preventDefault();
      event.stopPropagation();
      const key = event.key.toLowerCase();
      const redo = key === "y" || (key === "z" && event.shiftKey);
      stepHistory(redo);
      return;
    }
    if (event.nativeEvent.isComposing || event.nativeEvent.keyCode === 229) return;
    if (event.key === "Enter") {
      event.preventDefault();
      void apply();
    } else if (event.key === "Escape") {
      event.preventDefault();
      close();
    }
  };

  const onEditorBeforeInput = (event: FormEvent<HTMLTextAreaElement>) => {
    const inputType = (event.nativeEvent as InputEvent).inputType;
    if (inputType !== "historyUndo" && inputType !== "historyRedo") return;
    event.preventDefault();
    stepHistory(inputType === "historyRedo");
  };

  if (!enabled) return null;
  return createPortal(
    <>
      {hold && (
        <div
          className="nota-language-dev-hold nota-language-dev-ui"
          style={{ left: hold.left, top: hold.top, width: hold.width }}
          aria-hidden="true"
        >
          <span style={{ animationDuration: `${HOLD_MS}ms` }} />
        </div>
      )}
      {editors.map((item, index) => {
        const active = index === editors.length - 1;
        return (
          <div
            key={`${index}:${item.source}`}
            ref={active ? panel : undefined}
            className="nota-language-dev-panel nota-language-dev-ui"
            data-active={active}
            data-modal-layer="true"
            style={{ left: item.left, top: item.top, width: item.width }}
            role="dialog"
            aria-label={t("Edit translation")}
          >
            <div className="nota-language-dev-meta">
              <span>{t("Source")}</span>
              <div className="nota-language-dev-pair">
                <span aria-hidden="true">“</span>
                <code data-language-source={item.source}>{item.source}</code>
                <span aria-hidden="true">”/“</span>
                <code>{translationForSourceIn(baseLanguage, item.source)}</code>
                <span aria-hidden="true">”</span>
              </div>
            </div>
            <textarea
              ref={active ? input : undefined}
              className="nota-language-dev-input"
              style={item.font}
              value={item.value}
              rows={2}
              disabled={!active}
              spellCheck={false}
              aria-label={t("Translation")}
              onPointerDown={() => {
                if (active) input.current?.focus({ preventScroll: true });
              }}
              onBeforeInput={active ? onEditorBeforeInput : undefined}
              onChange={(event) =>
                active
                  ? updateTopEditor((current) =>
                      withHistory(current, event.target.value),
                    )
                  : undefined
              }
              onKeyDown={active ? onEditorKeyDown : undefined}
            />
            {item.sources.length > 1 && (
              <select
                className="nota-language-dev-source"
                value={item.source}
                disabled={!active}
                aria-label={t("Choose the source string")}
                onChange={(event) => {
                  const source = event.target.value;
                  updateTopEditor((current) => {
                    const value = translationForSource(source);
                    return {
                      ...current,
                      source,
                      value,
                      history: [value],
                      historyIndex: 0,
                    };
                  });
                }}
              >
                {item.sources.map((source) => (
                  <option key={source} value={source}>
                    {source}
                  </option>
                ))}
              </select>
            )}
            <div className="nota-language-dev-actions">
              <span>{t("Enter to apply · Esc to cancel")}</span>
              <button type="button" disabled={!active} onClick={close}>
                {t("Cancel")}
              </button>
              <button
                type="button"
                className="is-primary"
                disabled={!active}
                onClick={() => void apply()}
              >
                {t("Apply")}
              </button>
            </div>
          </div>
        );
      })}
    </>,
    document.body,
  );
}
