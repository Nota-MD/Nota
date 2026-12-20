import {
  useEffect,
  useMemo,
  type Dispatch,
  type ReactNode,
  type RefObject,
  type SetStateAction,
} from "react";

import type { CommandState } from "@nota-md/core/editor/command-state";
import type { SelectionSnapshot } from "@nota-md/core/editor/caret-snapshot";
import type { DocId, Document, PluginReviewDiff, ViewMode } from "@/bridge/ipc";
import type { Settings } from "@/bridge/types";
import type { Toast } from "@/ui/Toasts";
import { recognizeTextItemType } from "@nota-md/core/editor/file-kind";
import { EditorPane, type EditorPaneHandle } from "@/ui/EditorPane";
import { ExternalChangeBar } from "@/ui/ExternalChangeBar";
import { FindBar } from "@/ui/FindBar";
import { FormatBar } from "@/ui/FormatBar";
import { ReviewBar } from "@/ui/ReviewBar";
import { ReviewPane } from "@/ui/ReviewPane";
import { TableToolbar } from "@/ui/TableToolbar";
import type { Dialogs } from "@/ui/useDialogs";
import type { documentApi } from "@/ui/useDocuments";
import type { commandApi } from "@/ui/useEditorCommands";
import type { ExternalChangesOutput } from "@/ui/useExternalChanges";
import type { findBar } from "@/ui/useFindBar";
import type { PluginsState } from "@/ui/usePlugins";
import type { ReviewViewOutput } from "@/ui/useReviewView";
import type { SessionOutput } from "@/ui/useSession";
import { usePointLink } from "@/ui/useLinkClick";
import { useT } from "@/i18n";
import type { Counts } from "@/ui/outline";


export interface EditorAreaWiring {

  mainArea: RefObject<HTMLElement | null>;

  cellStyleConvertBar: RefObject<HTMLDivElement | null>;

  editor: RefObject<EditorPaneHandle | null>;

  activeDoc: Document | null;
  settings: Settings | null;

  viewMode: ViewMode;
  focusMode: boolean;
  typewriter: boolean;
                       onlyReadMode: boolean;

  cellStyleConvertBarOpen: boolean;

  commandState: CommandState | null;
  setCommandState: Dispatch<SetStateAction<CommandState | null>>;

  runCommand: commandApi["run"];

  runMenuCommand: (id: string) => void;
  disabledCommands: ReadonlySet<string>;
  menuChecks: Record<string, boolean>;


  insertImageLike: () => Promise<void>;

  onSelectionSnapshot: (snapshot: SelectionSnapshot | null) => void;

  documentApi: documentApi;
  onTextCounts?: (docId: DocId, counts: Counts) => void;
  findBar: findBar;
  reviewView: ReviewViewOutput;
  externalChanges: ExternalChangesOutput;
  session: SessionOutput;
  plugin: PluginsState;

  dialog: Dialogs;


  refreshDocs: () => Promise<unknown>;
  toast: (message: string, level?: Toast["level"]) => void;


  bottomPart: ReactNode;
}


export function EditorArea({ wiring }: { wiring: EditorAreaWiring }) {
  const t = useT();
  const { mainArea, cellStyleConvertBar, editor, activeDoc, settings, viewMode, focusMode, typewriter, onlyReadMode } = wiring;
  const { cellStyleConvertBarOpen, commandState, setCommandState, runCommand, runMenuCommand, disabledCommands, menuChecks, insertImageLike, onSelectionSnapshot, refreshDocs, toast } =
    wiring;
  const {
    documentApi,
    onTextCounts,
    findBar,
    reviewView,
    externalChanges,
    session,
    plugin,
    dialog,
  } = wiring;


  usePointLink({
    mainArea,
    askLink: dialog.askLink,
    runCommand,
    toast,
    openDocument: documentApi.openPath,
    documentPath: activeDoc?.path ?? null,
    keyboardExperience: settings?.editor?.keyboard_experience ?? true,
  });

  const { recordActivity, saveDoc, closeDoc } = documentApi;
  const { findOpen, replaceReplaceLine, matchSituationSituation, reportMatch, closeFind, replaceCurrentMatch, replaceAll } = findBar;
  const {
    activeJumpPreview,
    panelPreview,
    viewMode: reviewViewMode,
    setViewMode,
    dismissPreview,
  } = reviewView;
  const {
    changes,
    ignoreChange,
    reloadFromDisk: reloadExternalChange,
    inspectExternalChange,
    comparison: externalComparison,
    closeComparison,
  } = externalChanges;
  const { scrollForPath, recordScrollPosition } = session;
  const externalReview = useMemo<PluginReviewDiff | null>(
    () =>
      externalComparison
        ? {
            kind: "diff",
            plugin: "",
            title: `${t("Changes on disk")} / ${externalComparison.title}`,
            text: externalComparison.diskText,
            accept: null,
            reject: null,
          }
        : null,
    [externalComparison, t],
  );
  const inlineReview = activeJumpPreview ?? externalReview;

  useEffect(() => {
    if (externalReview && !activeJumpPreview) setViewMode("result");
  }, [activeJumpPreview, externalReview, setViewMode]);

  return (


    <main
      className="app-main"
      ref={mainArea}
      data-review={
        inlineReview
          ? "inline"
          : panelPreview
            ? "true"
            : undefined
      }
    >





      <ExternalChangeBar
        changes={changes}
        ignoreChange={ignoreChange}
        reloadFromDisk={reloadExternalChange}
        inspectExternalChange={(id) => void inspectExternalChange(id)}
        inspectedChangeId={externalComparison?.id ?? null}
        closeComparison={closeComparison}
      />
      {activeDoc && findOpen && (


        <FindBar
          key={`find-${activeDoc.id}`}
          status={matchSituationSituation}
          onQuery={(q, o) => editor.current?.setFind(q, o)}
          onStep={(d) => editor.current?.findStep(d)}
          onReplace={replaceCurrentMatch}
          onReplaceAll={replaceAll}
          onClose={closeFind}
          showReplaceReplace={replaceReplaceLine}
        />
      )}
      {activeDoc && cellStyleConvertBarOpen && (


        <FormatBar
          ref={cellStyleConvertBar}
          state={commandState}


          onCommand={(id) => (id === "image" ? void insertImageLike() : runCommand(id))}
          onMenuCommand={runMenuCommand}
          disabled={disabledCommands}
          checks={menuChecks}
          focusEditor={() => editor.current?.focus()}
        />
      )}
      <TableToolbar
        visible={viewMode === "wysiwyg" && Boolean(commandState?.inTable)}
        documentKey={activeDoc?.id ?? ""}
        run={runCommand}
      />
      {inlineReview && (


        <ReviewBar
          review={inlineReview}
          viewMode={reviewViewMode}
          onViewMode={setViewMode}


          onCall={async (command) => {
            if (activeJumpPreview) {
              const succeeded = await plugin.configure(activeJumpPreview.plugin, command);
              if (succeeded) await plugin.receivePreview();
            }
          }}
          onClose={() => {
            if (activeJumpPreview) void plugin.receivePreview();
            else closeComparison();
          }}


          onEscape={() => {
            if (activeJumpPreview) dismissPreview();
            else closeComparison();
          }}
        />
      )}
      {activeDoc && (
        <EditorPane
          ref={editor}
          key={activeDoc.id}
          doc={activeDoc}
          mode={viewMode}


          plainText={activeDoc.path !== null && recognizeTextItemType(activeDoc.path) === "text"}
          strict={settings?.strict_markdown ?? false}
          physics={settings?.enable_physics ?? false}


          emoji={settings?.editor?.emoji_autocomplete ?? false}
          autoPair={settings?.editor?.auto_pair ?? false}
          htmlTagAutocomplete={settings?.editor?.html_tag_autocomplete ?? true}
          keyboardExperience={settings?.editor?.keyboard_experience ?? true}
          defaultIndent={settings?.editor?.default_indent ?? 2}
          knuthPlass={settings?.editor?.knuth_plass ?? true}
          sourceOverflow={settings?.editor?.source_overflow ?? "wrap"}
          vimInput={plugin.editorInput}
          onVimCommand={(command) => {
            if (command === "save") void saveDoc(activeDoc.id);
            else void closeDoc(activeDoc.id);
          }}


          markdown={settings?.markdown}
          focusMode={focusMode}
          focusScope={settings?.editor?.focus_scope ?? "paragraph"}
          typewriter={typewriter}
          onlyReadMode={onlyReadMode}


          contentWidth={settings?.content_width ?? 760}
          limitTextWidth={settings?.limit_text_width ?? false}
          limitPageMargin={settings?.limit_page_margin ?? false}
          pageMarginTop={settings?.page_margin_top ?? 48}
          pageMarginBottom={settings?.page_margin_bottom ?? 120}
          pageMarginLeft={settings?.page_margin_left ?? 56}
          pageMarginRight={settings?.page_margin_right ?? 56}


          spellcheckLanguage={settings?.editor?.spellcheck_langs[0]}


          documentTypography={settings?.document}
          readingSpeed={settings?.appearance.reading_speed ?? 382}
          onTextCounts={onTextCounts}


          initialScrollRatio={scrollForPath(activeDoc.path)}
          onScroll={(ratio) => {
            if (activeDoc.path) {
              recordScrollPosition(activeDoc.path, ratio);
            }
          }}
          onCommandState={setCommandState}
          onSelectionSnapshot={onSelectionSnapshot}
          onFindStatus={reportMatch}
          onToast={toast}
          onDocsChanged={refreshDocs}
          onActivity={recordActivity}


          review={inlineReview}
          previewMode={reviewViewMode}
          onReviewEscape={() => {
            if (activeJumpPreview) dismissPreview();
            else closeComparison();
          }}
        />
      )}

      {panelPreview && (


        <ReviewPane
          plugin={panelPreview.plugin}
          panel={panelPreview.panel}


          plugins={plugin.plugins}
          panels={plugin.panels}
          onClose={() => void plugin.receivePreview()}
          onOpenSidebar={() => plugin.focusPanel(panelPreview.plugin, panelPreview.panel)}
          onCall={plugin.configure}
          prepareDocument={plugin.prepareDocument}
          askPrompt={dialog.askPrompt}
        />
      )}







      {wiring.bottomPart}
    </main>
  );
}
