




























































import type { Node as PMNode } from "@milkdown/kit/prose/model";
import { redo, undo } from "@milkdown/kit/prose/history";
import { NodeSelection } from "@milkdown/kit/prose/state";
import type { EditorView, NodeView } from "@milkdown/kit/prose/view";
import { $view } from "@milkdown/kit/utils";







import { coreTranslate as t } from "./core-host";
import {
  allLanguages,
  awaitLanguageTable,
  relatedLanguages,
  requestCodeBlockFocus,
  searchLanguages,
} from "@/editor/code-block";
import type { codeBlockEditor } from "@/editor/code-block-cm";
import { createLanguagePicker } from "@/editor/lang-picker";
import {
  bootstrapCodeBlockExit,
  codeBlockExitTransaction,
  moveBootstrapCodeBlockCaret,
  type CodeBlockExitSide,
} from "@/editor/code-block-boundary";

import {
  diagramLanguageFromFence,
  imageTableSpec,
  mermaidSourceForLanguage,
} from "@/editor/diagram-node";
import {
  checkBufferSave,
  distinguishAgainFollowDone,
  followAboveTheme,
  readDiagramTheme,
  render,
  writeBufferSave,
  type RenderResult,
} from "./diagram-render";
import { fitDiagramSize } from "./diagram-size";
import { vimInputConfig, vimInputHooks } from "./plugin-vim-input";
import { findScrollContainer } from "./scroll-into-view";
import {
  observeNearViewport,
} from "./viewport-visibility";


const nodeName = "diagram";


const guardDebounceMilliSeconds = 250;
const pendingDiagramFlushes = new Set<() => void>();

export function flushPendingDiagramSources(): void {
  for (const flush of [...pendingDiagramFlushes]) flush();
}

function readSource(node: PMNode): string {
  const value2: unknown = node.attrs.value;
  return typeof value2 === "string" ? value2 : "";
}








function diagramIdentity(node: PMNode): string {
  const value2: unknown = node.attrs.identity;
  return typeof value2 === "string" ? value2 : "";
}

export function isSaveShortcut(
  event: Pick<KeyboardEvent, "key" | "ctrlKey" | "metaKey" | "altKey">,
): boolean {
  return (
    (event.ctrlKey || event.metaKey) &&
    !event.altKey &&
    event.key.toLowerCase() === "s"
  );
}

function createFullDiagramView(
  initialNode: PMNode,
  view: EditorView,
  getPos: () => number | undefined,
): NodeView {

      // <div class="nota-diagram">
      //   <div class="nota-diagram-body">


      //






      const dom = document.createElement("div");
      dom.className = "nota-diagram md-diagram-panel md-fences-adv-panel";

      const body = document.createElement("div");
      body.className = "nota-diagram-body";

      const sourceShell = document.createElement("pre");
      sourceShell.className =
        "nota-diagram-source-shell nota-source-surface md-fences ty-contain-cm";

      const sourceBox = document.createElement("div");
      sourceBox.className = "nota-diagram-source nota-diagram-cm";
      const sourceBootstrap = document.createElement("textarea");
      sourceBootstrap.className = "nota-diagram-source-bootstrap";
      sourceBootstrap.value = readSource(initialNode);
      sourceBootstrap.rows = Math.max(3, sourceBootstrap.value.split("\n").length);
      sourceBootstrap.spellcheck = false;
      sourceBootstrap.setAttribute("aria-label", t("Diagram source"));
      sourceBox.append(sourceBootstrap);

      const preview = document.createElement("pre");
      preview.className =
        "nota-diagram-preview nota-code-theme-surface nota-source-surface md-fences ty-contain-cm";

      const language = document.createElement("span");
      language.className = "nota-code-lang-wrap";

      sourceShell.append(sourceBox, language);
      body.append(sourceShell, preview);
      dom.append(body);







      let current = initialNode;

      const readCurrentLanguage = () =>
        String(current.attrs.language ?? "mermaid");

      const convertToCodeBlock = (languageName: string) => {
        const pos = getPos();
        if (typeof pos !== "number") return;
        const node = view.state.doc.nodeAt(pos);
        const codeType = view.state.schema.nodes.code_block;
        if (!node || !codeType) return;
        const sourceText = codeEditor?.getText() ?? sourceBootstrap.value;
        const codeNode = codeType.create(
          { language: languageName, meta: "" },
          sourceText ? view.state.schema.text(sourceText) : undefined,
        );
        view.dispatch(
          view.state.tr
            .replaceWith(pos, pos + node.nodeSize, codeNode)
            .scrollIntoView(),
        );
        queueMicrotask(() => requestCodeBlockFocus(view, pos));
      };

      const applyDiagramLanguage = (languageName: string) => {
        const languageNameNormalized = diagramLanguageFromFence(languageName);
        if (!languageNameNormalized) {
          convertToCodeBlock(languageName);
          return;
        }
        firstDispatch();
        const pos = getPos();
        if (typeof pos !== "number") return;
        const node = view.state.doc.nodeAt(pos);
        if (!node || node.type.name !== nodeName) return;
        view.dispatch(
          view.state.tr.setNodeMarkup(pos, undefined, {
            ...node.attrs,
            language: languageNameNormalized,
          }),
        );
        languagePicker.setLanguage(languageNameNormalized);
      };

      const languagePicker = createLanguagePicker({
        allLanguages,
        searchSearchLanguage: searchLanguages,
        prepare: awaitLanguageTable,
        distinguishName: relatedLanguages,
        currentLanguage: readCurrentLanguage,
        selectLanguage: applyDiagramLanguage,
        restoreFocus: () =>
          codeEditor?.clusterFocus() ?? sourceBootstrap.focus(),
      });
      language.append(languagePicker.dom);

      let mostAfterDispatch = readSource(initialNode);

      let rendered = false;

      let renderedTheme = "";

      let representNumber = 0;

      let guardDebounce: number | null = null;
      let codeEditor: codeBlockEditor | null = null;
      let editorDisposed = false;
      let editorStarted = false;
      let previewStarted = false;
      let virtualized = false;
      let stopViewportObserver: (() => void) | null = null;
      let diagramImage: SVGSVGElement | null = null;

      function fitDiagramToPreview(): void {
        const image = diagramImage;
        if (!image || !image.isConnected) return;

        const style = getComputedStyle(preview);
        const horizontalPadding =
          (Number.parseFloat(style.paddingLeft) || 0) +
          (Number.parseFloat(style.paddingRight) || 0);
        const verticalPadding =
          (Number.parseFloat(style.paddingTop) || 0) +
          (Number.parseFloat(style.paddingBottom) || 0);
        const horizontalBorder =
          (Number.parseFloat(style.borderLeftWidth) || 0) +
          (Number.parseFloat(style.borderRightWidth) || 0);
        const verticalBorder =
          (Number.parseFloat(style.borderTopWidth) || 0) +
          (Number.parseFloat(style.borderBottomWidth) || 0);
        const previewRect = preview.getBoundingClientRect();
        const measuredWidth =
          previewRect.width > 0 ? previewRect.width : preview.clientWidth;
        const availableWidth =
          measuredWidth > 0
            ? Math.max(0, measuredWidth - horizontalPadding - horizontalBorder)
            : 0;
        const rawMaxHeight = style.maxHeight.trim();
        let maxHeight = 0;
        if (rawMaxHeight && rawMaxHeight !== "none") {
          const match = /^(-?\d+(?:\.\d+)?)px$/.exec(rawMaxHeight);
          if (match) {
            const parsed = Number(match[1]);
            if (Number.isFinite(parsed) && parsed > 0) maxHeight = parsed;
          } else {
            const viewportHeight = image.ownerDocument.defaultView?.innerHeight ?? 0;
            if (viewportHeight > 0) {
              maxHeight = Math.min(viewportHeight * 0.72, 760);
            }
          }
        }
        const availableHeight =
          maxHeight > 0
            ? Math.max(0, maxHeight - verticalPadding - verticalBorder)
            : 0;
        const viewBoxWidth = image.viewBox.baseVal.width;
        const viewBoxHeight = image.viewBox.baseVal.height;
        const attributeWidth = Number.parseFloat(image.getAttribute("width") ?? "");
        const attributeHeight = Number.parseFloat(image.getAttribute("height") ?? "");
        const naturalWidth =
          viewBoxWidth > 0
            ? viewBoxWidth
            : Number.isFinite(attributeWidth) && attributeWidth > 0
              ? attributeWidth
              : availableWidth;
        const naturalHeight =
          viewBoxHeight > 0
            ? viewBoxHeight
            : Number.isFinite(attributeHeight) && attributeHeight > 0
              ? attributeHeight
              : availableHeight;
        const fitted = fitDiagramSize(
          naturalWidth,
          naturalHeight,
          availableWidth,
          availableHeight,
        );

        image.style.setProperty("width", `${fitted.width}px`, "important");
        image.style.setProperty("height", `${fitted.height}px`, "important");
        image.style.setProperty("max-width", "100%", "important");
        image.style.setProperty("max-height", "none", "important");
        image.setAttribute("preserveAspectRatio", "xMidYMid meet");
      }

      const previewResizeObserver =
        typeof ResizeObserver === "undefined" ? null : new ResizeObserver(fitDiagramToPreview);
      previewResizeObserver?.observe(preview);


      /**
       * The diagram mirrors a math block: the rendered result is the resting
       * state, and the source editor is only visible while this block owns
       * focus. Clicking the preview is an explicit request to edit.
       */
      function enterEditing(): void {
        if (!view.editable) return;
        dom.classList.add("nota-diagram-editing");
        ensureDiagramEditor();
      }

      function leaveEditing(): void {
        firstDispatch();
        dom.classList.remove("nota-diagram-editing");
      }

      function focusSource(): void {
        enterEditing();
        requestAnimationFrame(() => {
          if (editorDisposed) return;
          if (codeEditor) codeEditor.clusterFocus();
          else {
            ensureDiagramEditor();
            sourceBootstrap.focus();
          }
        });
      }

      dom.addEventListener("nota-code-block-focus", focusSource);


      function descriptionCard(markTitle: string, body2: string, PressButton: string | null): HTMLElement {
        const card = document.createElement("div");
        card.className = "nota-diagram-note";

        const title = document.createElement("div");
        title.className = "nota-diagram-note-title";
        title.textContent = markTitle;
        card.append(title);





        const text4 = document.createElement("div");
        text4.className = "nota-diagram-note-detail";
        text4.textContent = body2;
        card.append(text4);

        if (PressButton) {
          const press = document.createElement("button");
          press.type = "button";
          press.className = "nota-code-btn nota-diagram-note-btn";
          press.textContent = PressButton;
          press.addEventListener("mousedown", (e) => e.preventDefault());
          press.addEventListener("click", () => codeEditor?.clusterFocus() ?? sourceBootstrap.focus());
          card.append(press);
        }
        return card;
      }







      function draw(result2: RenderResult | null): void {
        rendered = true;
        diagramImage = null;
        preview.style.removeProperty("min-height");
        preview.removeAttribute("title");
        preview.replaceChildren();

        if (result2 === null) {
          preview.dataset.state = "empty";
          const empty = document.createElement("div");
          empty.className = "nota-diagram-empty";
          empty.textContent = t("Empty");
          preview.append(empty);
          return;
        }

        if (result2.state === "error") {
          preview.dataset.state = "error";
          preview.title = result2.clearMessage;
          if (result2.imageShape) {
            preview.innerHTML = result2.imageShape;
            const image = preview.querySelector("svg");
            if (image instanceof SVGSVGElement) {
              diagramImage = image;
              fitDiagramToPreview();
              return;
            }
          }
          preview.append(
            descriptionCard(
              t("The diagram has a syntax error and cannot be drawn (your source is untouched in the document)."),
              result2.clearMessage,
              null,
            ),
          );
          return;
        }

        preview.dataset.state = "ok";



        preview.innerHTML = result2.imageShape;
        const image = preview.querySelector("svg");
        if (image instanceof SVGSVGElement) {
          diagramImage = image;
          fitDiagramToPreview();
        }
      }

      function drawExternal(languageName: string, source2: string): void {
        rendered = true;
        preview.dataset.state = "source";
        preview.replaceChildren(
          descriptionCard(
            t("{0} diagrams use the diagram frame, but this build has no local renderer.", languageName),
            source2,
            t("Edit source"),
          ),
        );
      }


      function drawMiddle(): void {
        preview.dataset.state = "loading";
        preview.replaceChildren(descriptionCard(t("Rendering the diagram…"), t("Mermaid is parsing this source."), null));
      }






      async function sameStep(): Promise<void> {
        const source2 = readSource(current);
        const languageName = String(current.attrs.language ?? "mermaid");
        languagePicker.setLanguage(languageName);
        const theme = readDiagramTheme(dom, view.dom);
        renderedTheme = theme.key;

        if (source2.trim() === "") {


          representNumber++;
          draw(null);
          return;
        }

        if (languageName === "plantuml" || languageName === "graphviz") {
          representNumber++;
          drawExternal(languageName, source2);
          return;
        }




        const renderSource = mermaidSourceForLanguage(languageName, source2);
        const key = `${diagramIdentity(current)}|${languageName}|${theme.key}`;
        const match = checkBufferSave(key, renderSource);
        if (match) {
          representNumber++;
          draw(match);
          return;
        }

        const selfOfRepresentNumber = ++representNumber;

        if (!rendered) drawMiddle();

        const result2 = await render(renderSource, theme);

        if (selfOfRepresentNumber !== representNumber) return;
        writeBufferSave(key, renderSource, result2);
        renderedTheme = theme.key;
        draw(result2);
      }







      function dispatch(newValueSource: string): void {
        const pos = getPos();
        if (typeof pos !== "number") return;

        const node = view.state.doc.nodeAt(pos);
        if (!node || node.type.name !== nodeName) return;
        if (readSource(node) === newValueSource) return;

        mostAfterDispatch = newValueSource;
        view.dispatch(
          view.state.tr.setNodeMarkup(pos, undefined, { ...node.attrs, value: newValueSource }),
        );
      }


      function firstDispatch(): void {
        if (guardDebounce === null) return;
        window.clearTimeout(guardDebounce);
        guardDebounce = null;
        dispatch(codeEditor?.getText() ?? sourceBootstrap.value);
      }

      pendingDiagramFlushes.add(firstDispatch);

      function leaveDiagram(side: CodeBlockExitSide): void {
        firstDispatch();
        const pos = getPos();
        if (typeof pos !== "number") return;
        const node = view.state.doc.nodeAt(pos);
        if (!node || node.type.name !== nodeName) return;
        const transaction = codeBlockExitTransaction(view.state, pos, node, side);
        if (!transaction) return;
        leaveEditing();
        view.dispatch(transaction.scrollIntoView());
        view.focus();
      }

      const leaveHeadCell = () => leaveDiagram("before");
      const leaveTailCell = () => leaveDiagram("after");





      const convertSource = (newText: string) => {
        sourceBootstrap.rows = Math.max(3, newText.split("\n").length);
        if (guardDebounce !== null) window.clearTimeout(guardDebounce);
        guardDebounce = window.setTimeout(() => {
          guardDebounce = null;
          dispatch(newText);
        }, guardDebounceMilliSeconds);
      };
      sourceBootstrap.addEventListener("input", () => convertSource(sourceBootstrap.value));
      sourceBootstrap.addEventListener("focusin", () => ensureDiagramEditor());
      sourceBootstrap.addEventListener("keydown", (event) => {
        if (event.isComposing || event.keyCode === 229) return;
        if (isSaveShortcut(event)) {
          firstDispatch();
          return;
        }
        if (event.key === "Escape") {
          event.preventDefault();
          firstDispatch();
          leaveEditing();
          view.focus();
          return;
        }
        if (event.isComposing || event.shiftKey || event.ctrlKey || event.metaKey || event.altKey) return;
        const caret = sourceBootstrap.selectionStart;
        if (caret === null || caret !== sourceBootstrap.selectionEnd) return;
        const exit = bootstrapCodeBlockExit(sourceBootstrap.value, caret, event.key);
        if (exit) {
          event.preventDefault();
          event.stopPropagation();
          if (exit === "before") leaveHeadCell();
          else leaveTailCell();
          return;
        }
        if (["ArrowLeft", "ArrowUp", "ArrowRight", "ArrowDown"].includes(event.key)) {
          event.preventDefault();
          event.stopPropagation();
          const next = moveBootstrapCodeBlockCaret(sourceBootstrap.value, caret, event.key);
          sourceBootstrap.setSelectionRange(next, next);
        }
      });

      function ensureDiagramEditor(): void {
        if (editorStarted || editorDisposed) return;
        editorStarted = true;
        void import("@/editor/code-block-cm")
          .then(({ createCodeBlockEditor }) => {
            if (editorDisposed || !dom.isConnected) return;
            const editor = createCodeBlockEditor({
              initialStartText: readSource(current),
              initialStartLanguage:
                String(current.attrs.language ?? "mermaid") === "mermaid"
                  ? "mermaid"
                  : "plaintext",
              nativeLineNumbers: true,
              textChangeConvert: convertSource,
              clusterFocus: () => {

              },
              loseFocus: firstDispatch,
              undoCancel: () => undo(view.state, view.dispatch, view),
              heavyDo: () => redo(view.state, view.dispatch, view),
              openHeadBackCell: () => view.focus(),
              leaveHeadCell,
              leaveTailCell,
              vimInput: vimInputConfig(view.state),
              vimHooks: vimInputHooks(view),
            });
            codeEditor = editor;
            const restoreFocus =
              dom.classList.contains("nota-diagram-editing") &&
              dom.contains(document.activeElement);
            sourceBox.replaceChildren(editor.view.dom);
            editor.view.contentDOM.setAttribute("aria-label", t("Diagram source"));
            if (restoreFocus) {
              // Replacing the bootstrap textarea briefly moves focus to body.
              // Transfer it before the deferred focusout check closes the source.
              editor.clusterFocus();
              requestAnimationFrame(() => {
                if (
                  !editorDisposed &&
                  dom.classList.contains("nota-diagram-editing") &&
                  !dom.contains(document.activeElement)
                ) {
                  editor.clusterFocus();
                }
              });
            }
            editor.view.dom.addEventListener("keydown", (event) => {
              if (event.isComposing || event.keyCode === 229 || editor.view.composing) {
                return;
              }
              if (isSaveShortcut(event)) {
                firstDispatch();
                return;
              }
              if (event.key !== "Escape") return;
              event.preventDefault();
              firstDispatch();
              leaveEditing();
              view.focus();
            });
          })
          .catch((error: unknown) => {
            console.error("[nota] diagram source editor failed to load", error);
            sourceBootstrap.classList.add("nota-code-bootstrap-error");
          });
      }

      const revealDiagram = () => {
        virtualized = false;
        previewStarted = true;
        void sameStep();
      };

      function hydrateAroundViewport(): void {
        if (!virtualized) {
          revealDiagram();
          return;
        }
        virtualized = false;
        const scroller = findScrollContainer(view.dom);
        const beforeTop = dom.getBoundingClientRect().top;
        void sameStep().finally(() => {
          requestAnimationFrame(() => {
            if (!dom.isConnected || !scroller) return;
            const difference = dom.getBoundingClientRect().top - beforeTop;
            if (Math.abs(difference) >= 1) scroller.scrollTop += difference;
          });
        });
      }

      if (!view.editable) queueMicrotask(revealDiagram);
      else {
        stopViewportObserver = observeNearViewport(dom, view, (near) => {
          if (!near) return;
          stopViewportObserver?.();
          stopViewportObserver = null;
          hydrateAroundViewport();
        });
      }



      const handleDiagramMouseDown = (event: MouseEvent) => {
        if (!view.editable || event.button !== 0) return;
        const target = event.target;
        if (
          !(target instanceof Element) ||
          sourceShell.contains(target) ||
          target.closest("button, a, input, textarea, select") !== null
        ) {
          return;
        }
        event.preventDefault();
        event.stopPropagation();
        focusSource();
      };
      dom.addEventListener("mousedown", handleDiagramMouseDown);

      sourceShell.addEventListener("focusin", enterEditing);
      sourceShell.addEventListener("focusout", (event) => {
        const next = event.relatedTarget;
        if (!(next instanceof Node) || !dom.contains(next)) firstDispatch();
        window.setTimeout(() => {
          if (!dom.contains(document.activeElement)) leaveEditing();
        }, 0);
      });










      const isOwnedTarget = (target: EventTarget | null): boolean =>
        target instanceof Element &&
        (sourceShell.contains(target) || target.closest("button") !== null);



      const followTheme = (): void => {
        if (
          !virtualized &&
          previewStarted &&
          readDiagramTheme(dom, view.dom).key !== renderedTheme
        ) {
          void sameStep();
        }
      };
      followAboveTheme(followTheme);


      function sameStepEditable(): void {
        dom.classList.toggle("nota-diagram-readonly", !view.editable);
        if (!view.editable) dom.classList.remove("nota-diagram-editing");
      }

      sameStepEditable();

      const initialSelection = view.state.selection;
      if (
        initialSelection instanceof NodeSelection &&
        initialSelection.from === getPos()
      ) {
        queueMicrotask(focusSource);
      }

      return {
        dom,

        update: (afterUpdate: PMNode): boolean => {

          if (afterUpdate.type !== initialNode.type) return false;

          const newValueSource = readSource(afterUpdate);



          const sourceChanged = newValueSource !== mostAfterDispatch;
          current = afterUpdate;
          codeEditor?.setVimInput(vimInputConfig(view.state));

          if (sourceChanged) {
            mostAfterDispatch = newValueSource;
            if (codeEditor && codeEditor.getText() !== newValueSource) codeEditor.setText(newValueSource);
            else if (!codeEditor && sourceBootstrap.value !== newValueSource) {
              sourceBootstrap.value = newValueSource;
            }
          }

          sameStepEditable();
          if (view.editable) {
            const position = getPos();
            const selection = view.state.selection;
            if (typeof position === "number") {
              const inside =
                selection.from >= position &&
                selection.to <= position + afterUpdate.nodeSize;
              if (
                selection instanceof NodeSelection &&
                selection.from === position &&
                !dom.classList.contains("nota-diagram-editing")
              ) {
                queueMicrotask(() => {
                  if (view.isDestroyed || editorDisposed) return;
                  const currentSelection = view.state.selection;
                  if (
                    currentSelection instanceof NodeSelection &&
                    currentSelection.from === getPos()
                  ) {
                    focusSource();
                  }
                });
              }
              if (!inside && !dom.contains(document.activeElement)) {
                leaveEditing();
              }
            }
          }

          if (previewStarted && !virtualized) void sameStep();
          return true;
        },



        stopEvent: (e) => isOwnedTarget(e.target),






        ignoreMutation: () => true,

        destroy: () => {
          editorDisposed = true;
          dom.removeEventListener("nota-code-block-focus", focusSource);
          dom.removeEventListener("mousedown", handleDiagramMouseDown);
          pendingDiagramFlushes.delete(firstDispatch);
          stopViewportObserver?.();
          stopViewportObserver = null;
          previewResizeObserver?.disconnect();

          representNumber++;


          firstDispatch();
          codeEditor?.cancelDestroy();
          languagePicker.cancelDestroy();
          distinguishAgainFollowDone(followTheme);
        },
      };
}

export const diagramView = $view(
  imageTableSpec.node,
  () => (initialNode: PMNode, view: EditorView, getPos: () => number | undefined) =>
    createFullDiagramView(initialNode, view, getPos),
);
