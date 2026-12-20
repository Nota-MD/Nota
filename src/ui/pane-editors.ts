


































import type { PluginReviewDiff, SourceOverflow } from "@/bridge/ipc";
import { notaCoreHost } from "@/bridge/nota-core-host";
import type { SelectionSnapshot } from "@nota-md/core/editor/caret-snapshot";
import type { CommandState } from "@nota-md/core/editor/command-state";
import { createEditor, type EditorHandle } from "@nota-md/core/editor/create";
import type { FindStatus } from "@nota-md/core/editor/find";
import type { InlineExtensionFlags } from "@nota-md/core/editor/inline-marks";
import type { SourceHandle } from "@nota-md/core/editor/source";
import type { punctuationSettings } from "@nota-md/core/editor/smart-punctuation";
import type { WritingMode } from "@nota-md/core/editor/writing-modes";
import type { VimInputConfig, VimInputHooks } from "@nota-md/core/editor/plugin-vim-types";
import type { MarkdownSyntaxStyle } from "@nota-md/core/editor/markdown-syntax-style";


export interface MainWindowContext {

  root: HTMLElement;

  initial: string;

  documentPath: string | null;

  strict: boolean;

  WritingMode: WritingMode;

  preview: PluginReviewDiff | null;
  onReviewEscape: () => void;
  onFindStatus: (s: FindStatus) => void;

  onSelection: (snapshot: SelectionSnapshot) => void;
  onChange: (markdown: string) => void;

  readOnly?: boolean;
}

export interface WysiwygParameter extends MainWindowContext {

  onCommandState: (s: CommandState | null) => void;
  physics: boolean;
  inlineExtensions: InlineExtensionFlags;
  autoLinks: boolean;
  autoPair: boolean;
  htmlTagAutocomplete: boolean;
  keyboardExperience: boolean;
  defaultIndent: number;
  knuthPlass: boolean;
  punctuation: punctuationSettings;
  selfActionMoreCorrect: boolean;
  emoji: boolean;
  markdownSyntaxStyle: MarkdownSyntaxStyle;
  vimInput?: {
    config: VimInputConfig | null;
    hooks?: VimInputHooks;
  };
}

export interface sourceOptions extends Omit<MainWindowContext, "onChange"> {

  plainText: boolean;

  sourceOverflow: SourceOverflow;

  htmlTagAutocomplete?: boolean;




  onDocumentActivity: () => void;
}







export async function createWysiwygEditor(parameter: WysiwygParameter): Promise<EditorHandle> {
  const {
    root,
    initial,
    documentPath,
    strict,
    physics,
    inlineExtensions,
    autoLinks,
    autoPair,
    htmlTagAutocomplete,
    keyboardExperience,
    defaultIndent,
    knuthPlass,
    punctuation,
    selfActionMoreCorrect,
    emoji,
    markdownSyntaxStyle,
    vimInput,
    WritingMode,
    preview,
    onReviewEscape,
    onCommandState,
    onFindStatus,
    onSelection,
    onChange,
    readOnly,
  } = parameter;
  return createEditor({
    root,
    host: notaCoreHost,
    initialMarkdown: initial,
    documentPath,




    //





    //



    strict,
    physics,


    inlineMarks: inlineExtensions,
    autoLinks,
    autoPair,
    htmlTagAutocomplete,
    keyboardExperience,
    defaultIndent,
    knuthPlass,



    punctuation,
    selfActionMoreCorrect,



    emoji,
    markdownSyntaxStyle,
    vimInput,
    writingModes: WritingMode,

    review: preview,
    onReviewEscape,

    onCommandState,
    onFindStatus,
    onSelection,
    onChange,
    readOnly,
  });
}









export async function createSourceEditingDevice(parameter: sourceOptions): Promise<SourceHandle> {
  const {
    root,
    initial,
    strict,
    plainText,
    sourceOverflow,
    htmlTagAutocomplete,
    WritingMode,
    preview,
    onReviewEscape,
    onFindStatus,
    onSelection,
    onDocumentActivity,
  } = parameter;
  const { createSourceEditor } = await import("@nota-md/core/editor/source");
  return createSourceEditor({
    root,
    initialMarkdown: initial,
    strict,
    plainText,
    sourceOverflow,
    htmlTagAutocomplete,



    writingModes: WritingMode,

    review: preview,
    onReviewEscape,
    onFindStatus,
    onSelection,
    onDocumentActivity,
    readOnly: parameter.readOnly ?? false,
  });
}
