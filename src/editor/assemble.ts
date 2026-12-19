import {
  Editor,
  rootCtx,
  defaultValueCtx,
  editorViewOptionsCtx,
  remarkStringifyOptionsCtx,
} from "@milkdown/kit/core";
import { commonmark } from "@milkdown/kit/preset/commonmark";
import { gfm } from "@milkdown/kit/preset/gfm";
import { history } from "@milkdown/kit/plugin/history";
import { cursor } from "@milkdown/kit/plugin/cursor";
import { blinkingCaretPlugin } from "./blink-caret";
import { clipboard } from "@milkdown/kit/plugin/clipboard";
import { indent, indentConfig } from "@milkdown/kit/plugin/indent";
import { trailingLinePlugin } from "./trailing-line";

import { lazyPrism } from "./lazy-prism";

import { math, mathOptionsCtx } from "./math-schema";

import {
  emphasisKeymap,
  emphasisStarInputRule,
  emphasisUnderscoreInputRule,
  inlineCodeInputRule,
  insertHrInputRule,
  strongInputRule,
  strongKeymap,
  syncHeadingIdPlugin,
  wrapInHeadingInputRule,
} from "@milkdown/kit/preset/commonmark";
import { inlineMarkKeymap } from "./command-table";

const removedCommonmarkPlugins = new Set<unknown>([
  insertHrInputRule,
  strongKeymap,
  emphasisKeymap,
  syncHeadingIdPlugin,
]);

import { joinFrontMatter } from "@/editor/front-matter";

import { previewMiddleQuestion, previewPlugin } from "./review-prose";

import { $prose } from "@milkdown/kit/utils";

import { createSpellCheckPlugin } from "./spell-check";

import { coverWritePlugin } from "./overtype";
import { vimInputPlugin } from "./plugin-vim-input";
import { instantRender } from "./instant-render";
import { knuthPlassPlugin } from "./knuth-plass/plugin";

import {
  inlineSyntaxNodePlugins,
  literalInlineInput,
  markHint,
} from "./mark-hint";
import {
  inlineEscapeNodePlugins,
  remarkInlineEscapePlugins,
} from "./inline-escape";
import { compositionPruneGuard, webkitImeKeyGuard } from "./ime-guard";

import { taskList } from "./task-list";

import { tableInputRule, tableInput } from "./table-input";
import { gfmTable } from "./gfm-table";
import { blockContainerKeypress } from "./block-keys";

import {
  commitPendingHeadingOnEnter,
  headingBoundaryShortcuts,
} from "./heading-on-enter";
import {
  paragraphWithoutBlankLine,
  emptyDocumentSchema,
} from "./empty-paragraph";

import { codeBlockKeyboardEntry, codeBlockView } from "./code-block";
import { codeBlockSchemaWithMeta } from "./code-block-meta";
import { encloseBarLanguageFillAll } from "./fence-lang";

import {
  mermaidCodeBlockConversionPlugin,
  imageTableParse,
  imageTableSpecPlugin,
  diagramFenceEnter,
} from "./diagram-node";
import {
  explicitImageInput,
  explicitImageTyping,
} from "./image-markdown-input";

import { diagramView } from "./diagram-view";

import { mathView } from "./math-view-registry";
import { atomicSelection } from "./atomic-selection";
import { textSelection } from "./text-selection";

import { videoView } from "./video-view";
import { imageSourceSyntaxSpec } from "./image-source-schema";

import {
  mathBlockOnEnter,
  commonStyleCommit,
  commonStyleInput,
} from "./math-input";

import {
  dollarDelimiterAnnotationPlugin,
  inlineMathHandler,
  inlineMathSpec,
  latexMathDelimiter,
} from "./math-delim";

import { strictDollarDelimiterPlugin } from "./math-currency";

import { textHandlerChain } from "./text-handlers";

import {
  enableGfmStrikethrough,
  inlineMarkParse,
  inlineMarkHandler,
  inlineMarkSpecPlugin,
  inlineMarkCommand,
  inlineMarkInputRules,
  type InlineExtensionFlags,
} from "./inline-marks";

import { blockHTMLParse, blockHTMLSpecPlugin } from "./html-block";
import { blockHTMLInput, blockHTMLView } from "./html-block-view";
import { htmlTagCompletionInput } from "./html-tag-input";
import { liveToc } from "./live-toc";
import { footnoteNavigation } from "./footnote";
import { githubDocsCompat } from "./github-docs";
import { gitHubNoticePlugin } from "./github-alert";

import {
  punctuationInput,
  punctuationDecoration,
  type punctuationSettings,
} from "./smart-punctuation";

import { selfActionMoreCorrectInput } from "./auto-correct";
import { autoPair as autoPairPlugin } from "./auto-pair";
import { linkSourceNodePlugins, linkSourceReveal } from "./link-source-reveal";

import {
  autoLinkBoundary,
  explicitLinkDraft,
  linkBoundarySpec,
  selfActionLinkInput,
} from "./url-link";

import { pastePlacementPlugin } from "./paste";

import { tableTab } from "./table-tab";
import { textTab } from "./text-tab";

import { tableEnterKey } from "./table-enter";

import { moveKeymap } from "./move-block";

import { emojiInputRules, emojiFillAll } from "./emoji";

import { fillAllImageSliceAttribute } from "./image-attrs";
import { mathOptionsFor } from "./math-macros";

import { selectionSnapshotPlugin } from "./caret-snapshot";
import { cursorStatePlugin } from "./command-state";
import { writingModePlugin } from "./writing-modes";
import {
  headingIdPlugin,
  headingIdsOnParse,
  headingSchemaWithIds,
} from "./heading-id";
import { markdownChangeListener } from "./markdown-change";
import { createFrontMatterEnterRule } from "./front-matter-enter";

import { findPlugin } from "./find";
import type { CreateOptions } from "./create-types";
import {
  markdownStringifyOptions,
  resolveMarkdownSyntaxStyle,
} from "./markdown-syntax-style";

export interface InstallConfigureParameter {
  root: HTMLElement;

  body2: string;

  physics: boolean;
  knuthPlass: boolean;

  readOnly: boolean;

  documentPath: string | null;

  strict: boolean;
  inlineExtensions: InlineExtensionFlags;
  autoLinks: boolean;
  autoPair: boolean;
  htmlTagAutocomplete: boolean;
  keyboardExperience: boolean;
  defaultIndent: number;
  punctuation: punctuationSettings;
  selfActionMoreCorrect: boolean;
  emoji: boolean;
  markdownSyntaxStyle?: CreateOptions["markdownSyntaxStyle"];

  onChange?: (markdown: string) => void;

  getFrontMatter: () => string | null;
  onFrontMatterStart: () => void;

  options: Pick<
    CreateOptions,
    | "onCommandState"
    | "onFindStatus"
    | "onSelection"
    | "writingModes"
    | "review"
    | "onReviewEscape"
  >;

  vimInput: CreateOptions["vimInput"];
}

export async function installConfigureActualExample(
  parameter: InstallConfigureParameter,
): Promise<Editor> {
  const {
    root,
    body2,
    physics,
    knuthPlass: knuthPlassEnabled,
    readOnly,
    documentPath,
    strict,
    inlineExtensions,
    autoLinks,
    autoPair,
    htmlTagAutocomplete,
    keyboardExperience: keyboardExperienceEnabled,
    defaultIndent,
    punctuation,
    selfActionMoreCorrect,
    emoji,
    markdownSyntaxStyle,
    onChange,
    options,
  } = parameter;
  const markdownChanges =
    onChange && !readOnly
      ? markdownChangeListener((markdown, previous) => {
          if (markdown === previous) return;
          onChange(joinFrontMatter(parameter.getFrontMatter(), markdown));
        })
      : [];
  const mount = document.createElement("div");
  mount.className = "nota-editor-root";
  mount.style.display = "contents";
  root.replaceChildren(mount);

  const editor = await Editor.make()
    .config((ctx) => {
      ctx.set(rootCtx, mount);
      ctx.set(defaultValueCtx, body2);
      ctx.set(indentConfig.key, {
        type: "space" as const,
        size: defaultIndent,
      });

      enableGfmStrikethrough(ctx);

      const stringifyStyle = resolveMarkdownSyntaxStyle(
        body2,
        markdownSyntaxStyle,
      );
      ctx.update(remarkStringifyOptionsCtx, (prev) => ({
        ...prev,

        ...markdownStringifyOptions(stringifyStyle),
        handlers: {
          ...prev.handlers,

          ...inlineMarkHandler(),

          text: textHandlerChain(prev.handlers?.text),

          inlineMath: inlineMathHandler(),
        },
      }));

      ctx.set(mathOptionsCtx.key, mathOptionsFor(physics));

      ctx.update(editorViewOptionsCtx, (prev) => ({
        ...prev,

        editable: (state) => !readOnly && !previewMiddleQuestion(state),
        attributes: {
          ...(typeof prev.attributes === "function" ? {} : prev.attributes),
          id: "write",
        },
      }));
    })

    .use(diagramFenceEnter)
    .use(encloseBarLanguageFillAll)
    .use(readOnly ? [] : [compositionPruneGuard, webkitImeKeyGuard])
    .use(readOnly ? [] : [literalInlineInput(autoPair)])
    .use(readOnly ? [] : [inlineMarkKeymap])
    .use(
      readOnly
        ? []
        : [
            createFrontMatterEnterRule(
              () => parameter.getFrontMatter() !== null,
              parameter.onFrontMatterStart,
            ),
          ],
    )
    .use(
      commonmark.filter(
        (plugin) =>
          plugin !== wrapInHeadingInputRule &&
          !removedCommonmarkPlugins.has(plugin) &&
          plugin !== emphasisStarInputRule &&
          plugin !== emphasisUnderscoreInputRule &&
          plugin !== inlineCodeInputRule &&
          plugin !== strongInputRule,
      ),
    )
    .use(headingSchemaWithIds)
    .use(headingIdsOnParse)
    .use(headingIdPlugin)

    .use(inlineMarkSpecPlugin)

    .use(inlineMarkCommand)

    .use(readOnly ? [] : [explicitLinkDraft(), explicitImageTyping()])
    .use(readOnly || !autoPair ? [] : [autoPairPlugin(true, punctuation)])
    .use(
      readOnly || !keyboardExperienceEnabled
        ? []
        : [...linkSourceNodePlugins, linkSourceReveal],
    )
    .use(inlineMarkInputRules(inlineExtensions))
    .use(gfm)
    .use(gfmTable)
    .use(codeBlockSchemaWithMeta)
    .use(gitHubNoticePlugin)

    .use(punctuationInput(punctuation))
    .use(punctuationDecoration(punctuation))

    .use(selfActionMoreCorrectInput(selfActionMoreCorrect))

    .use(autoLinks ? [...selfActionLinkInput(), autoLinkBoundary()] : [])

    .use(explicitImageInput())

    .use(emojiInputRules(emoji))

    .use(emojiFillAll(emoji && !readOnly))

    .use(inlineMarkParse(inlineExtensions))

    .use(fillAllImageSliceAttribute)

    .use(blockHTMLSpecPlugin)
    .use(blockHTMLParse())

    .use(blockHTMLView(documentPath))
    .use(readOnly ? [] : [blockHTMLInput, htmlTagCompletionInput(htmlTagAutocomplete)])
    .use(githubDocsCompat)

    .use(footnoteNavigation)

    .use($prose(() => createSpellCheckPlugin()))

    .use($prose(() => coverWritePlugin()))

    .use(readOnly ? [] : [blockContainerKeypress])
    .use(
      readOnly || !parameter.vimInput
        ? []
        : [vimInputPlugin(parameter.vimInput.config, parameter.vimInput.hooks)],
    )
    .use(history)
    .use(markdownChanges)
    .use(cursor)
    .use(readOnly ? [] : [$prose(() => blinkingCaretPlugin())])

    .use(pastePlacementPlugin(autoLinks))
    .use(clipboard)

    .use(tableTab())
    .use(textTab(defaultIndent))
    .use(readOnly ? [] : [tableEnterKey])

    .use(readOnly ? [] : [codeBlockKeyboardEntry, moveKeymap])
    .use(indent)
    .use(trailingLinePlugin)
    .use(instantRender)
    .use(knuthPlassPlugin(knuthPlassEnabled))
    .use(taskList)
    .use(tableInputRule)
    .use(tableInput)

    .use(commitPendingHeadingOnEnter(strict))

    .use(headingBoundaryShortcuts(strict))

    .use(paragraphWithoutBlankLine)

    .use(emptyDocumentSchema)
    .use(codeBlockView)
    .use(lazyPrism())

    .use(math)

    .use(linkBoundarySpec)
    .use(commonStyleInput)
    .use(commonStyleCommit)

    .use(mathBlockOnEnter)

    .use(inlineMathSpec)
    .use(latexMathDelimiter)
    .use(dollarDelimiterAnnotationPlugin)

    .use(strictDollarDelimiterPlugin)

    .use(imageTableSpecPlugin)
    .use(mermaidCodeBlockConversionPlugin)
    .use(imageTableParse())
    .use(diagramView)

    .use(mathView)
    .use(atomicSelection)
    .use(textSelection)

    .use(liveToc)

    .use(imageSourceSyntaxSpec)
    .use(videoView(documentPath))

    .use(
      options.onCommandState ? [cursorStatePlugin(options.onCommandState)] : [],
    )

    .use(options.onFindStatus ? [findPlugin(options.onFindStatus)] : [])

    .use(
      options.onSelection ? [selectionSnapshotPlugin(options.onSelection)] : [],
    )

    .use(readOnly ? [] : [writingModePlugin(options.writingModes)])

    .use(
      readOnly
        ? []
        : [
            ...remarkInlineEscapePlugins,
            ...inlineSyntaxNodePlugins,
            ...inlineEscapeNodePlugins,
            markHint,
          ],
    )

    .use(
      readOnly
        ? []
        : [
            previewPlugin(
              options.review ?? null,
              options.onReviewEscape ?? (() => {}),
            ),
          ],
    )
    .create();
  return editor;
}
