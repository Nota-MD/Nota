import {
  useEffect,
  useRef,
  useState,
  type CSSProperties,
  type Ref,
} from "react";

import {
  api,
  type DocId,
  type Document,
  type DocumentSettings,
  type FocusScope,
  type MarkdownSettings,
  type PluginReviewDiff,
  type SourceOverflow,
  type ViewMode,
} from "@/bridge/ipc";
import { documentTypographyVars } from "@/styles/doc-typography";
import { useT } from "@/i18n";
import { finishEditorBootstrap } from "@/ui/useBootReveal";
import { LARGE_TEXT_THRESHOLD } from "@/editor/file-kind";
import type { previewMode } from "@/editor/review";
import {
  type CommandPayload,
  type EditorCommand,
  type EditorHandle,
  type SelectionContent,
} from "@/editor/create";


import { FrontMatterBanner, type FrontMatterBannerHandle } from "@/ui/FrontMatterBanner";
import type { CommandState } from "@/editor/command-state";
import type { SelectionSnapshot } from "@/editor/caret-snapshot";
import { countText, type Counts } from "@/ui/outline";


import { useEditorSettings } from "@/ui/useEditorSettings";

import { useEditorSentenceHandle } from "@/ui/useEditorHandle";

import { useSelectionSnapshot } from "@/ui/useCursorSnapshot";
import {
  typewriterClass,
  typewriterPaddingCssProperty,
  typewriterPaddingForViewport,
  type WritingMode,
} from "@/editor/writing-modes";
import { emptyFindState, type FindOptions, type FindStatus } from "@/editor/find";
import { readElementScrollRatio, readScrollRatio, restoreScrollRatio } from "@/editor/scroll-into-view";
import { createDeferredSnapshot } from "@/editor/deferred-snapshot";
import type { DeferredSnapshot } from "@/editor/deferred-snapshot";
import { debugError, debugEvent } from "@/ui/debug-log";
import type { SourceHandle } from "@/editor/source";


import { createSourceEditingDevice, createWysiwygEditor, createPreviewEditor } from "@/ui/pane-editors";
import {
  initialVimStatus,
  type VimInputConfig,
  type VimInputStatus,
} from "@/editor/plugin-vim-types";
import { VimStatusOverlay } from "@/ui/VimStatusOverlay";
import { recallEditorSelection, rememberEditorSelection } from "@/ui/editor-selection-memory";

export interface EditorPaneHandle {
  getMarkdown: () => string | undefined;
  setMarkdown: (markdown: string) => void;
  setMarkdownFromHost: (markdown: string) => void;


  runCommand: (name: EditorCommand, payload?: CommandPayload) => boolean;


  setFind: (query: string, options: FindOptions) => void;
  findStep: (direction: 1 | -1) => void;
  clearFind: () => void;
  replaceCurrent: (text: string) => boolean;
  replaceAll: (text: string) => number;


  jumpToMarkTitle: (target: { line: number; index: number }) => void;


  selection: () => SelectionContent | null;


  insertAtCursorPlace: (text: string) => boolean;


  focus: () => void;
}

interface Props {
  doc: Document;

  mode: ViewMode;


  strict: boolean;


  physics: boolean;


  plainText?: boolean;


  emoji: boolean;

  autoPair: boolean;

  keyboardExperience: boolean;

  defaultIndent: number;

  sourceOverflow: SourceOverflow;


  markdown?: MarkdownSettings;


  focusMode: boolean;
  focusScope: FocusScope;
  typewriter: boolean;
                                  onlyReadMode: boolean;

  vimInput?: VimInputConfig | null;

  onVimCommand?: (command: "save" | "close") => void;


  initialScrollRatio?: number;


  onScroll?: (compareExample: number) => void;


  contentWidth: number;


  spellcheckLanguage?: string;


  limitTextWidth: boolean;


  documentTypography?: DocumentSettings;
  readingSpeed: number;
  onTextCounts?: (docId: DocId, counts: Counts) => void;


  onCommandState: (state: CommandState | null) => void;

  onSelectionSnapshot?: (snapshot: SelectionSnapshot | null) => void;

  onFindStatus: (status: FindStatus) => void;
  onToast: (message: string, level?: "info" | "warn" | "error" | "success") => void;
  onDocsChanged: () => Promise<unknown>;


  onActivity: () => void;


  review?: PluginReviewDiff | null;


  previewMode: previewMode;

  onReviewEscape?: () => void;
  ref?: Ref<EditorPaneHandle>;
}


const SYNC_DEBOUNCE_MS = 300;

const LARGE_SYNC_DEBOUNCE_MS = 1000;

const LARGE_DOCS_REFRESH_MS = 1500;

const PREVIEW_DEBOUNCE_MS = 150;


export function EditorPane({
  doc,
  mode,
  strict,
  physics,
  plainText = false,
  emoji,
  autoPair,
  keyboardExperience,
  defaultIndent,
  sourceOverflow,
  markdown,
  focusMode,
  focusScope,
  typewriter,
  onlyReadMode,
  vimInput = null,
  onVimCommand,
  initialScrollRatio,
  onScroll,
  contentWidth,
  limitTextWidth,
  spellcheckLanguage,
  documentTypography,
  readingSpeed,
  onTextCounts,
  onCommandState,
  onSelectionSnapshot,
  onFindStatus,
  onToast,
  onDocsChanged,
  onActivity,
  review,
  previewMode,
  onReviewEscape,
  ref,
}: Props) {
  const mountRef = useRef<HTMLDivElement>(null);
  const previewMountRef = useRef<HTMLDivElement>(null);
  const handleRef = useRef<EditorHandle | SourceHandle | null>(null);
  const previewHandleRef = useRef<EditorHandle | null>(null);
  const timerRef = useRef<number | null>(null);
  const previewTimerRef = useRef<number | null>(null);
  const sourceSnapshotRef = useRef<DeferredSnapshot | null>(null);

  const latestRef = useRef(doc.text);


  const largeTextItemRef = useRef(doc.text.length > LARGE_TEXT_THRESHOLD);

  const aboveCountRefreshNewTextLevelRef = useRef(0);
  const [ready, setReady] = useState(false);


  const horizontalWidthRef = useRef<FrontMatterBannerHandle>(null);
  const t = useT();


  const commandStateRef = useRef(onCommandState);
  commandStateRef.current = onCommandState;
  const selectionSnapshotRef = useRef(onSelectionSnapshot);
  selectionSnapshotRef.current = onSelectionSnapshot;
  const textCountsRef = useRef(onTextCounts);
  textCountsRef.current = onTextCounts;
  const readingSpeedRef = useRef(readingSpeed);
  readingSpeedRef.current = readingSpeed;

  const findStatusRef = useRef(onFindStatus);
  findStatusRef.current = onFindStatus;


  const activityRef = useRef(onActivity);
  activityRef.current = onActivity;
  const vimInputRef = useRef(vimInput);
  vimInputRef.current = vimInput;
  const onVimCommandRef = useRef(onVimCommand);
  onVimCommandRef.current = onVimCommand;
  const [vimStatus, setVimStatus] = useState<VimInputStatus | null>(null);
  const paneRef = useRef<HTMLDivElement>(null);
  const displayedVimStatus: VimInputStatus | null =
    vimStatus?.enabled === true
      ? vimStatus
      : initialVimStatus(vimInput);


  const { recordSnapshot, clearSnapshotFixedTime } = useSelectionSnapshot(doc.id);
  const reportSelection = (snapshot: SelectionSnapshot) => {
    selectionSnapshotRef.current?.(snapshot);
    recordSnapshot(snapshot);
  };


  const initialScrollRatioRef = useRef(initialScrollRatio);
  initialScrollRatioRef.current = initialScrollRatio;

  const cancelPendingSync = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    sourceSnapshotRef.current?.cancel();
  };

  useEffect(() => {
    textCountsRef.current?.(doc.id, countText(latestRef.current, readingSpeed));
  }, [doc.id, readingSpeed]);


  const splitReplaceScrollRatioRef = useRef<number | null>(null);
  const scrollRatioReporterRef = useRef(onScroll);
  scrollRatioReporterRef.current = onScroll;

  const {
    inlineExtensions,
    autoLinks,
    autoPair: enabledAutoPair,
    defaultIndent: enabledDefaultIndent,
    punctuation,
    selfActionMoreCorrect,
    markdownSyntaxStyle,
  } = useEditorSettings(markdown, autoPair, defaultIndent);


  const writingModeRef = useRef<WritingMode>({ focus: focusMode, typewriter, focusScope });
  writingModeRef.current = { focus: focusMode, typewriter, focusScope };


  useEffect(() => {
    const pane = paneRef.current;
    if (!pane) return;
    const applyMode = () => {
      if (typewriter) {
        const padding = typewriterPaddingForViewport(pane.clientHeight);
        pane.style.setProperty(typewriterPaddingCssProperty, `${padding}px`);
      } else {
        pane.style.removeProperty(typewriterPaddingCssProperty);
      }
      handleRef.current?.setWritingModes({ focus: focusMode, typewriter, focusScope });
    };
    applyMode();
    if (!typewriter) return;

    let observer: ResizeObserver | null = null;
    const resize = () => applyMode();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", resize);
    } else {
      observer = new ResizeObserver(resize);
      observer.observe(pane);
    }
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", resize);
    };
  }, [focusMode, focusScope, typewriter]);

  useEffect(() => {
    document.documentElement.dataset.focusScope = focusScope;
  }, [focusScope]);


  useEffect(() => {
    const focusAfterReveal = () => {
      requestAnimationFrame(() => {
        handleRef.current?.focus();
      });
    };
    window.addEventListener("nota-window-shown", focusAfterReveal);
    return () => window.removeEventListener("nota-window-shown", focusAfterReveal);
  }, []);


  const reviewDataRef = useRef<PluginReviewDiff | null>(review ?? null);
  reviewDataRef.current = review ?? null;
  const backOutputRef = useRef(onReviewEscape);
  backOutputRef.current = onReviewEscape;


  useEffect(() => {
    handleRef.current?.setReview(review ?? null, previewMode);
  }, [review, previewMode]);

  useEffect(() => {
    const handle = handleRef.current;
    if (handle && "setSourceOverflow" in handle) {
      handle.setSourceOverflow(sourceOverflow);
    }
  }, [sourceOverflow, mode, ready]);


  useEffect(() => {
    previewHandleRef.current?.setMarkdown(review ? review.text : latestRef.current);
  }, [review]);


  useEditorSentenceHandle({
    ref,
    mainSentenceHandleRef: handleRef,
    previewSentenceHandleRef: previewHandleRef,
    mostNewTextLocalRef: latestRef,
    cancelPendingSync,
  });

  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;

    let disposed = false;
    let handle: EditorHandle | SourceHandle | null = null;
    let preview: EditorHandle | null = null;
    let countTimer: number | null = null;

    const scheduleCounts = (read: () => string | null) => {
      if (countTimer !== null) window.clearTimeout(countTimer);
      countTimer = window.setTimeout(() => {
        countTimer = null;
        const markdown = read();
        if (markdown === null || disposed) return;
        textCountsRef.current?.(
          doc.id,
          countText(markdown, readingSpeedRef.current),
        );
      }, largeTextItemRef.current ? 300 : 100);
    };


    const pushPreview = (markdown: string) => {
      if (previewTimerRef.current !== null) window.clearTimeout(previewTimerRef.current);
      previewTimerRef.current = window.setTimeout(() => {
        previewTimerRef.current = null;
        previewHandleRef.current?.setMarkdown(markdown);
      }, PREVIEW_DEBOUNCE_MS);
    };


    const pushGiveAfterEnd = async (markdown: string) => {
      try {
        await api.doc.sync(doc.id, markdown);
        const now = Date.now();
        if (
          !largeTextItemRef.current ||
          now - aboveCountRefreshNewTextLevelRef.current >= LARGE_DOCS_REFRESH_MS
        ) {
          await onDocsChanged();
          aboveCountRefreshNewTextLevelRef.current = now;
        }
      } catch (e) {
        onToast(t("Could not sync to the backend: {0}", String(e)), "error");
      }
    };

    const safeArrangeAfterEndSameStep = (getFullText: () => string | null) => {
      if (timerRef.current !== null) window.clearTimeout(timerRef.current);
      timerRef.current = window.setTimeout(() => {
        timerRef.current = null;
        const markdown = getFullText();
        if (markdown === null) return;
        void pushGiveAfterEnd(markdown);
      }, largeTextItemRef.current ? LARGE_SYNC_DEBOUNCE_MS : SYNC_DEBOUNCE_MS);
    };

    const sourceSnapshot = createDeferredSnapshot({
      delayMs: largeTextItemRef.current ? LARGE_SYNC_DEBOUNCE_MS : SYNC_DEBOUNCE_MS,
      read: () => handle?.getMarkdown() ?? null,
      deliver: (markdown) => {
        latestRef.current = markdown;
        horizontalWidthRef.current?.sameStep(markdown);
        if (mode === "split") pushPreview(markdown);
        void pushGiveAfterEnd(markdown);
      },
    });
    sourceSnapshotRef.current = sourceSnapshot;


    const recognizeWysiwygChangeAction = (markdown: string) => {
      latestRef.current = markdown;
      activityRef.current();
      horizontalWidthRef.current?.sameStep(markdown);
      if (mode === "split") pushPreview(markdown);
      scheduleCounts(() => markdown);
      safeArrangeAfterEndSameStep(() => markdown);
    };


    const recognizeSourceActivity = () => {
      activityRef.current();
      sourceSnapshot.touch();
      scheduleCounts(() => handle?.getMarkdown() ?? null);
    };

    (async () => {
      try {


        const initial = latestRef.current;


        horizontalWidthRef.current?.sameStep(initial, false);

        if (mode === "wysiwyg") {
          handle = await createWysiwygEditor({
            root: mount,
            initial,
            documentPath: doc.path,
            strict,
            physics,
            inlineExtensions,
            autoLinks,
            autoPair: enabledAutoPair,
            keyboardExperience,
            defaultIndent: enabledDefaultIndent,
            punctuation,
            selfActionMoreCorrect,
            emoji,
            markdownSyntaxStyle,
            vimInput:
              vimInputRef.current?.enabled === true
                ? {
                    config: vimInputRef.current,
                    hooks: {
                      onStatus: setVimStatus,
                      onCommand: (command) => onVimCommandRef.current?.(command),
                    },
                  }
                : undefined,
            WritingMode: writingModeRef.current,
            preview: reviewDataRef.current,
            onReviewEscape: () => backOutputRef.current?.(),
            onCommandState: (s) => commandStateRef.current(s),
            onFindStatus: (s) => findStatusRef.current(s),
            onSelection: reportSelection,
            onChange: recognizeWysiwygChangeAction,
            readOnly: onlyReadMode,
          });
        } else {


          commandStateRef.current(null);
          handle = await createSourceEditingDevice({
            root: mount,
            initial,
            documentPath: doc.path,
            strict,
            plainText,
            sourceOverflow,
            WritingMode: writingModeRef.current,
            preview: reviewDataRef.current,
            onReviewEscape: () => backOutputRef.current?.(),
            onFindStatus: (s) => findStatusRef.current(s),
            onSelection: reportSelection,
            onDocumentActivity: recognizeSourceActivity,
            readOnly: onlyReadMode,
          });
        }


        if (disposed) {
          handle.destroy();
          return;
        }

        handleRef.current = handle;


        if (mode === "split" && previewMountRef.current) {
          preview = await createPreviewEditor({
            root: previewMountRef.current,
            initial,
            documentPath: doc.path,
            strict,
            physics,
            inlineExtensions,
            punctuation,
          });
          if (disposed) {
            preview.destroy();
            previewHandleRef.current = null;
            return;
          }
          previewHandleRef.current = preview;
        }

        setReady(true);


        finishEditorBootstrap(mount, handle, recallEditorSelection(doc.id, mode), !onlyReadMode);


        const wantReturnTo = splitReplaceScrollRatioRef.current ?? initialScrollRatioRef.current;
        splitReplaceScrollRatioRef.current = null;
        debugEvent("editor", "editor ready", {
          mode,
          read_only: onlyReadMode,
          path: doc.path ?? "",
          chars: latestRef.current.length,
          scroll_ratio: wantReturnTo ?? 0,
        });
        if (wantReturnTo !== undefined) {
          requestAnimationFrame(() => {
            if (disposed) return;
            restoreScrollRatio(mount, wantReturnTo);
          });
        }


        const settled = handle.getMarkdown();
        latestRef.current = settled;
        scheduleCounts(() => settled);
        if (mode === "wysiwyg" && settled !== doc.text) {
          try {
            await api.doc.settle(doc.id, settled);
            await onDocsChanged();
            aboveCountRefreshNewTextLevelRef.current = Date.now();
          } catch (e) {

            console.warn("[nota] Could not claim text after load:", e);
          }
        }
      } catch (e) {
        debugError("editor", "editor startup failed", e, {
          mode,
          path: doc.path ?? "",
        });
        onToast(t("The editor failed to start: {0}", String(e)), "error");
      }
    })();

    return () => {
      disposed = true;
      const splitReplaceBeforeRatio = readScrollRatio(mount);
      if (splitReplaceBeforeRatio !== null) splitReplaceScrollRatioRef.current = splitReplaceBeforeRatio;
      debugEvent("editor", "editor disposed", {
        mode,
        path: doc.path ?? "",
        chars: latestRef.current.length,
        scroll_ratio: splitReplaceBeforeRatio ?? 0,
      });
      if (timerRef.current !== null) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }
      if (countTimer !== null) window.clearTimeout(countTimer);
      sourceSnapshot.cancel();
      if (sourceSnapshotRef.current === sourceSnapshot) {
        sourceSnapshotRef.current = null;
      }
      if (previewTimerRef.current !== null) {
        window.clearTimeout(previewTimerRef.current);
        previewTimerRef.current = null;
      }


      clearSnapshotFixedTime();


      const last = handleRef.current?.getMarkdown(); if (last !== undefined) latestRef.current = last;
      rememberEditorSelection(doc.id, mode, handleRef.current?.selectionRange() ?? null);

      handleRef.current = null;
      previewHandleRef.current = null;
      handle?.destroy();
      preview?.destroy();
      setReady(false);


      commandStateRef.current(null);


      findStatusRef.current(emptyFindState);
    };


    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [doc.id, mode, strict, physics, plainText, inlineExtensions, autoLinks, enabledAutoPair, keyboardExperience, enabledDefaultIndent, punctuation, selfActionMoreCorrect, emoji, markdownSyntaxStyle, onlyReadMode, vimInput?.enabled]);

  useEffect(() => {
    if (handleRef.current && "setVimInput" in handleRef.current) {
      handleRef.current.setVimInput(vimInput);
    }
    if (!vimInput?.enabled) setVimStatus(null);
  }, [vimInput]);


  const writeFrontMatter = (body: string | null) =>
    handleRef.current?.runCommand("frontMatter", { frontMatter: body });


  useEffect(() => {
    const mount = mountRef.current;
    if (!mount) return;
    let frame = 0;
    let currentContainer: HTMLElement | null = null;
    const report = (event: Event) => {
      const container = event.target;
      if (!(container instanceof HTMLElement)) return;
      currentContainer = container;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (!currentContainer?.isConnected) return;
        scrollRatioReporterRef.current?.(readElementScrollRatio(currentContainer));
      });
    };
    mount.addEventListener("scroll", report, { capture: true, passive: true });
    return () => {
      if (frame) cancelAnimationFrame(frame);
      mount.removeEventListener("scroll", report, { capture: true });
    };
  }, []);


  const lastDocIdRef = useRef(doc.id);
  if (lastDocIdRef.current !== doc.id) {
    lastDocIdRef.current = doc.id;
    latestRef.current = doc.text;
  }

  return (


    <div
      ref={paneRef}
      className={`editor-pane editor-pane-${mode}${typewriter ? ` ${typewriterClass}` : ""}`}
      data-doc-font-size={documentTypography?.custom_font_size ? "custom" : undefined}
      style={documentTypographyVars(documentTypography) as CSSProperties}
    >
      {!ready && <div className="editor-loading">{t("Preparing the editor…")}</div>}





      <FrontMatterBanner
        ref={horizontalWidthRef}
        show={mode === "wysiwyg"}
        writeFrontMatter={writeFrontMatter}
      />

      <div
        ref={mountRef}
        className="editor-mount"


        lang={spellcheckLanguage ? spellcheckLanguage.replace(/_/g, "-") : undefined}
        style={limitTextWidth ? { ["--content-width" as string]: `${contentWidth}px`, ["--doc-page-width" as string]: `${contentWidth}px` } : undefined}
      />
      <VimStatusOverlay status={displayedVimStatus} anchor={paneRef} />
      {mode === "split" && (


        <div ref={previewMountRef} className="editor-mount editor-preview" aria-readonly="true" />
      )}
    </div>
  );
}
