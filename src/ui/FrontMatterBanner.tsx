import { useEffect, useImperativeHandle, useRef, useState, type Ref } from "react";
import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { yaml } from "@codemirror/lang-yaml";
import { HighlightStyle, syntaxHighlighting } from "@codemirror/language";
import { EditorState } from "@codemirror/state";
import {
  EditorView,
  drawSelection,
  keymap,
  placeholder as placeholderExtension,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";

import {
  splitFrontMatter,
  splitFrontMatterBody,
  newFrontMatterTemplate,
} from "@nota-md/core/editor/front-matter";
import { sharedCodeMirrorCaret } from "@nota-md/core/editor/code-caret";
import { useT } from "@/i18n";
import { pageNonce } from "@nota-md/core/inline-style";

const removeConfirmMs = 4000;

const yamlHighlight = HighlightStyle.define([
  {
    tag: [tags.propertyName, tags.attributeName],
    color: "var(--code-keyword, var(--doc-fg, CanvasText))",
  },
  {
    tag: [tags.string, tags.special(tags.string)],
    color: "var(--code-string, var(--doc-fg, CanvasText))",
  },
  {
    tag: [tags.number, tags.bool, tags.null],
    color: "var(--code-number, var(--doc-fg, CanvasText))",
  },
  {
    tag: tags.comment,
    color: "var(--code-comment, var(--doc-fg, CanvasText))",
    fontStyle: "italic",
  },
  {
    tag: tags.punctuation,
    color: "var(--doc-fg, CanvasText)",
  },
]);

const yamlTheme = EditorView.theme({
  "&": {
    backgroundColor: "transparent",
    color: "var(--doc-fg, CanvasText)",
    fontSize: "0.88em",
  },
  "&.cm-focused": { outline: "none" },
  ".cm-scroller": {
    fontFamily: "var(--font-mono)",
    lineHeight: "1.6",
    overflow: "auto",
  },
  ".cm-content": {
    padding: "0",
    minHeight: "1.6em",
    caretColor: "var(--accent)",
  },
  ".cm-line": { padding: "0" },
  ".cm-cursor": { borderLeftColor: "var(--accent)" },
  ".cm-placeholder": { color: "var(--fg-muted)" },
  ".cm-selectionBackground, &.cm-focused .cm-selectionBackground, ::selection": {
    backgroundColor: "color-mix(in srgb, var(--accent) 22%, transparent)",
  },
});

function FrontMatterSource({
  value,
  onChange,
  focusRequest,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  focusRequest: number;
  label: string;
}) {
  const hostRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const onChangeRef = useRef(onChange);
  const initialValueRef = useRef(value);
  onChangeRef.current = onChange;

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    const view = new EditorView({
      parent: host,
      state: EditorState.create({
        doc: initialValueRef.current,
        extensions: [
          EditorView.cspNonce.of(pageNonce(document)),
          history(),
          yaml(),
          syntaxHighlighting(yamlHighlight),
          drawSelection(),
          sharedCodeMirrorCaret(),
          placeholderExtension(label),
          EditorView.lineWrapping,
          EditorView.contentAttributes.of({
            "aria-label": label,
            spellcheck: "false",
          }),
          keymap.of([...defaultKeymap, ...historyKeymap]),
          yamlTheme,
          EditorView.updateListener.of((update) => {
            if (update.docChanged) onChangeRef.current(update.state.doc.toString());
          }),
        ],
      }),
    });
    viewRef.current = view;
    const focusFromPointer = () => {
      view.focus();
    };
    host.addEventListener("pointerdown", focusFromPointer, true);
    host.addEventListener("mousedown", focusFromPointer, true);
    return () => {
      host.removeEventListener("pointerdown", focusFromPointer, true);
      host.removeEventListener("mousedown", focusFromPointer, true);
      viewRef.current = null;
      view.destroy();
    };
  }, [label]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || view.state.doc.toString() === value) return;
    view.dispatch({
      changes: { from: 0, to: view.state.doc.length, insert: value },
    });
  }, [value]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view || focusRequest === 0) return;
    requestAnimationFrame(() => {
      if (viewRef.current !== view) return;
      view.focus();
      view.dispatch({
        selection: { anchor: view.state.doc.length },
        scrollIntoView: true,
      });
    });
  }, [focusRequest]);

  const focusAtEnd = (event: { target: EventTarget | null }) => {
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest(".cm-editor")) return;
    const view = viewRef.current;
    if (!view) return;
    view.focus();
    view.dispatch({
      selection: { anchor: view.state.doc.length },
      scrollIntoView: true,
    });
  };

  return (
    <div
      ref={hostRef}
      className="editor-frontmatter-source"
      onClick={focusAtEnd}
    />
  );
}

export interface FrontMatterBannerProps {
  show: boolean;
  writeFrontMatter: (body: string | null) => void;
}

export interface FrontMatterBannerHandle {
  sameStep: (markdown: string, allowExpand?: boolean) => void;
}

export function FrontMatterBanner({
  show,
  writeFrontMatter,
  ref,
}: FrontMatterBannerProps & { ref?: Ref<FrontMatterBannerHandle> }) {
  const t = useT();
  const [hasFrontMatter, setHasFrontMatter] = useState(false);
  const [frontMatterBody, setFrontMatterBody] = useState("");
  const [focusRequest, setFocusRequest] = useState(0);
  const [removePending, setRemovePending] = useState(false);
  const removeTimerRef = useRef<number | null>(null);
  const previousBodyRef = useRef<string | null>(null);

  const sameStep = (markdown: string) => {
    const block = splitFrontMatter(markdown).frontMatter;
    const body = block === null ? null : splitFrontMatterBody(block);
    const appeared = body !== null && previousBodyRef.current === null;
    previousBodyRef.current = body;
    setHasFrontMatter(body !== null);
    setFrontMatterBody(body ?? "");
    if (appeared && body === newFrontMatterTemplate) {
      setFocusRequest((value) => value + 1);
    }
  };

  useImperativeHandle(ref, () => ({ sameStep }), []);

  const clearRemoveTimer = () => {
    if (removeTimerRef.current !== null) {
      window.clearTimeout(removeTimerRef.current);
      removeTimerRef.current = null;
    }
  };

  const removeFrontMatter = () => {
    if (!removePending) {
      clearRemoveTimer();
      setRemovePending(true);
      removeTimerRef.current = window.setTimeout(() => {
        removeTimerRef.current = null;
        setRemovePending(false);
      }, removeConfirmMs);
      return;
    }
    clearRemoveTimer();
    setRemovePending(false);
    previousBodyRef.current = null;
    writeFrontMatter(null);
  };

  useEffect(() => clearRemoveTimer, []);

  if (!show || !hasFrontMatter) return null;

  return (
    <section className="editor-frontmatter" role="region" aria-label={t("Front matter")}>
      <FrontMatterSource
        value={frontMatterBody}
        focusRequest={focusRequest}
        label={t("YAML front matter")}
        onChange={(value) => {
          setFrontMatterBody(value);
          writeFrontMatter(value);
        }}
      />
      <button
        type="button"
        className="editor-frontmatter-del"
        data-arming={removePending ? "true" : undefined}
        title={t("The line itself goes away too — this one takes two clicks.")}
        onClick={removeFrontMatter}
      >
        {removePending ? t("Confirm delete") : t("Delete")}
      </button>
    </section>
  );
}
