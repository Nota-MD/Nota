import { imageSchema } from "@milkdown/kit/preset/commonmark";
import type { Node as PMNode } from "@milkdown/kit/prose/model";
import { TextSelection } from "@milkdown/kit/prose/state";
import type { EditorView, NodeView } from "@milkdown/kit/prose/view";
import { $view } from "@milkdown/kit/utils";
import {
  htmlImageSource,
  type ImageSourceAttributes,
} from "./image-source-schema";
import { imageFromHtmlOnly } from "./image-attrs";

import { coreImageDataUrl, coreTranslate as t } from "./core-host";
import { extension } from "./file-kind";
import { automaticImageName } from "./image-kind";
import { shouldHydrateNearViewport } from "./large-doc";
import { observeNearViewport } from "./viewport-visibility";

export const videoExtensions: readonly string[] = ["mp4", "m4v", "webm", "ogv"];

export function isVideoSource(address: string): boolean {
  const clean = address.split(/[?#]/, 1)[0] ?? "";
  return videoExtensions.includes(extension(clean));
}

function stringValue(value: unknown): string {
  return typeof value === "string" ? value : "";
}

function isExternalVideoAddress(address: string): boolean {
  return /^(?:https?:|data:|blob:|asset:)/i.test(address.trim());
}

export function resolveLocalImageSourcePath(
  address: string,
  documentPath: string | null,
): string | null {
  return resolveLocalImagePath(address.trim(), documentPath);
}

function resolveLocalImagePath(
  original: string,
  documentPath: string | null,
  source = original,
): string | null {
  if (!original || isExternalVideoAddress(original)) return null;
  if (original.toLowerCase().startsWith("file://")) {
    try {
      const url = new URL(original);
      let pathname = decodeURIComponent(url.pathname);
      if (/^\/[A-Za-z]:\//.test(pathname)) pathname = pathname.slice(1);
      if (url.hostname && url.hostname !== "localhost") {
        return `//${url.hostname}${pathname}`;
      }
      return pathname;
    } catch {
      return original.slice("file://".length);
    }
  }

  const windowsAbsoluteCorrect = /^[a-zA-Z]:[\\/]/.test(original);
  const unixAbsoluteCorrect = original.startsWith("/");
  const UNC = original.startsWith("\\\\");
  if (windowsAbsoluteCorrect || unixAbsoluteCorrect || UNC) return source;
  if (!documentPath) return null;

  const slantBar = documentPath.includes("\\") ? "\\" : "/";
  const split = documentPath.lastIndexOf(slantBar);
  if (split < 0) return null;
  const documentDirectory = documentPath.slice(0, split);
  const pathSegments = `${documentDirectory}${slantBar}${source}`.split(
    /[\\/]+/,
  );
  const resolvedSegments: string[] = [];
  for (const value of pathSegments) {
    if (!value || value === ".") continue;
    if (value === "..") {
      resolvedSegments.pop();
      continue;
    }
    resolvedSegments.push(value);
  }
  const resolvedPath = resolvedSegments.join(slantBar);
  if (UNC) return `\\\\${resolvedPath}`;
  return documentPath.startsWith("/") ? `/${resolvedPath}` : resolvedPath;
}

function decodeLocalImageAddress(address: string): string {
  return address.replace(/[^\\/]+/g, (segment) => {
    if (!segment.includes("%")) return segment;
    try {
      const decoded = decodeURIComponent(segment);
      // Decode filename characters while keeping path boundaries intact.
      if (decoded === "." || decoded === ".." || /[\\/:]|\x00/.test(decoded))
        return segment;
      return decoded;
    } catch {
      return segment;
    }
  });
}

export interface LocalImagePreviewPaths {
  path: string;
  decodedPath?: string;
}

export function resolveLocalImagePreviewPaths(
  address: string,
  documentPath: string | null,
): LocalImagePreviewPaths | null {
  const original = address.trim();
  const path = resolveLocalImagePath(original, documentPath);
  if (!path) return null;
  if (original.toLowerCase().startsWith("file://")) return { path };

  const decoded = decodeLocalImageAddress(original);
  if (decoded === original) return { path };
  const decodedPath = resolveLocalImagePath(original, documentPath, decoded);
  return decodedPath ? { path, decodedPath } : { path };
}

export function readLocalImagePreview({
  path,
  decodedPath,
}: LocalImagePreviewPaths): Promise<string> {
  const image = coreImageDataUrl(path);
  if (!decodedPath) return image;
  return image.catch(() => coreImageDataUrl(decodedPath));
}

interface MediaViewItem {
  dom: HTMLElement;

  mediaBody: HTMLImageElement | HTMLVideoElement;

  sourceBody: HTMLTextAreaElement | null;

  errorBody: HTMLSpanElement;

  deleteBody: HTMLButtonElement;

  isVideo: boolean;

  loadGeneration: number;
}

function createMediaView(isVideo: boolean): MediaViewItem {
  const errorBody = document.createElement("span");
  errorBody.className = "nota-media-error";
  errorBody.hidden = true;
  const deleteBody = document.createElement("button");
  deleteBody.type = "button";
  deleteBody.className = "nota-media-delete";
  deleteBody.title = isVideo ? t("Delete video") : t("Delete image");
  deleteBody.setAttribute("aria-label", deleteBody.title);
  deleteBody.textContent = "×";

  if (!isVideo) {
    const box = document.createElement("span");
    box.className = "nota-image";
    const sourceIcon = document.createElement("span");
    sourceIcon.className = "nota-image-source-icon";
    sourceIcon.setAttribute("aria-hidden", "true");
    const img = document.createElement("img");
    box.append(sourceIcon, img, errorBody, deleteBody);
    return {
      dom: box,
      mediaBody: img,
      sourceBody: null,
      errorBody,
      deleteBody,
      isVideo: false,
      loadGeneration: 0,
    };
  }

  const box = document.createElement("span");
  box.className = "nota-video";
  const video = document.createElement("video");

  video.preload = "metadata";
  video.controls = true;

  video.setAttribute("draggable", "false");
  box.append(video, errorBody, deleteBody);
  return {
    dom: box,
    mediaBody: video,
    sourceBody: null,
    errorBody,
    deleteBody,
    isVideo: true,
    loadGeneration: 0,
  };
}

function setMediaError(item: MediaViewItem, message: string | null): void {
  const text = message ?? "";
  if (item.errorBody.textContent !== text) item.errorBody.textContent = text;
  if (item.errorBody.hidden !== !message) item.errorBody.hidden = !message;
  const hasError = Boolean(message);
  if (item.dom.classList.contains("has-media-error") !== hasError) {
    item.dom.classList.toggle("has-media-error", hasError);
  }
}

function writeAttribute(
  item: MediaViewItem,
  node: PMNode,
  documentPath: string | null,
  loadMedia = true,
): void {
  const src = stringValue(node.attrs.src);
  const alt = stringValue(node.attrs.alt);
  const title = stringValue(node.attrs.title);
  const loadGeneration = ++item.loadGeneration;
  item.mediaBody.hidden = false;
  item.deleteBody.hidden = false;
  item.dom.classList.remove("has-invalid-source");
  item.mediaBody.dataset.notaSource = src;
  item.mediaBody.dataset.notaImageSyntax =
    stringValue(node.attrs.syntax) || "markdown";
  const zoom = Number(node.attrs.zoom ?? 100);
  const width = stringValue(node.attrs.width);
  const height = stringValue(node.attrs.height);
  item.mediaBody.dataset.notaImageZoom = String(zoom);
  if (width) item.mediaBody.setAttribute("width", width);
  else item.mediaBody.removeAttribute("width");
  if (height) item.mediaBody.setAttribute("height", height);
  else item.mediaBody.removeAttribute("height");
  item.dom.style.setProperty(
    "--nota-image-zoom",
    String(Number.isFinite(zoom) && zoom > 0 ? zoom / 100 : 1),
  );

  if (!loadMedia) {
    item.loadGeneration += 1;
    item.mediaBody.removeAttribute("src");
    return;
  }
  const localImage = resolveLocalImagePreviewPaths(src, documentPath);
  if (!localImage) {
    setMediaError(item, null);
    item.mediaBody.setAttribute("src", src);
  } else {
    item.mediaBody.removeAttribute("src");
    setMediaError(item, null);
    void readLocalImagePreview(localImage)
      .then((address) => {
        if (item.loadGeneration === loadGeneration) {
          item.mediaBody.setAttribute("src", address);
        }
      })
      .catch(() => {
        if (item.loadGeneration === loadGeneration) {
          item.mediaBody.removeAttribute("src");
          setMediaError(item, t("Image could not be loaded: {0}", src));
        }
      });
  }
  item.mediaBody.setAttribute("title", title);
  if (item.isVideo) {
    if (alt) item.mediaBody.setAttribute("aria-label", alt);
    else item.mediaBody.removeAttribute("aria-label");
  } else {
    item.mediaBody.setAttribute("alt", alt);
    if (item.sourceBody && document.activeElement !== item.sourceBody) {
      item.sourceBody.value = imageMarkdownSource(node);
      resizeImageSource(item.sourceBody);
    }
  }
}

function resizeImageSource(source: HTMLTextAreaElement): void {
  if (!source.isConnected) return;
  source.style.height = "0px";
  if (source.scrollHeight > 0) {
    source.style.height = `${source.scrollHeight}px`;
  }
}

export function imageSourceSelectionRange(
  source: string,
  attributes: { alt?: unknown; syntax?: unknown; zoom?: unknown },
): { start: number; end: number } {
  if (attributes.syntax === "html" || Number(attributes.zoom ?? 100) !== 100) {
    return { start: 0, end: source.length };
  }
  const selectedAlt = stringValue(attributes.alt).replaceAll("]", "\\]");
  return { start: 2, end: 2 + selectedAlt.length };
}

export function imageMarkdownSource(node: PMNode): string {
  const attributes: ImageSourceAttributes = {
    src: stringValue(node.attrs.src),
    alt: stringValue(node.attrs.alt),
    title: stringValue(node.attrs.title),
    syntax: node.attrs.syntax === "html" ? "html" : "markdown",
    zoom: Number(node.attrs.zoom ?? 100),
    width: stringValue(node.attrs.width),
    height: stringValue(node.attrs.height),
  };
  if (
    attributes.syntax === "html" ||
    attributes.zoom !== 100 ||
    attributes.width ||
    attributes.height
  ) {
    return htmlImageSource(attributes);
  }
  const src = attributes.src;
  const alt = attributes.alt.replaceAll("]", "\\]");
  const title = attributes.title.replaceAll('"', '\\"');
  return title ? `![${alt}](${src} "${title}")` : `![${alt}](${src})`;
}

export function parseImageMarkdownSource(
  source: string,
): ImageSourceAttributes | null {
  const html = imageFromHtmlOnly(source);
  if (html) return html;
  const match =
    /^\s*!\[((?:\\.|[^\]])*)\]\(\s*(\S+?)(?:\s+["']((?:\\.|[^"'])*)["'])?\s*\)\s*$/.exec(
      source,
    );
  if (!match) return null;
  return {
    alt: match[1]!.replaceAll("\\]", "]"),
    src: match[2]!,
    title: (match[3] ?? "").replaceAll('\\"', '"'),
    syntax: "markdown",
    zoom: 100,
  };
}

export function videoView(documentPath: string | null = null) {
  return $view(
    imageSchema.node,
    () =>
      (
        initialNode: PMNode,
        view: EditorView,
        getPos: () => number | undefined,
      ): NodeView => {
        const initial = createMediaView(
          isVideoSource(stringValue(initialNode.attrs.src)),
        );
        const isVideo = initial.isVideo;
        const viewportManaged = shouldHydrateNearViewport(
          view.state.doc.content.size,
        );
        let near = !viewportManaged;
        let stopViewportObserver: (() => void) | null = null;
        writeAttribute(initial, initialNode, documentPath, near);
        let currentNode = initialNode;
        const focusEditorWithoutScroll = () => {
          view.dom.focus({ preventScroll: true });
        };

        const removeMedia = (): void => {
          const position = getPos();
          if (position === undefined) return;
          const node = view.state.doc.nodeAt(position);
          if (!node || node.type.name !== "image") return;
          const tr = view.state.tr.delete(position, position + node.nodeSize);
          tr.setSelection(TextSelection.near(tr.doc.resolve(position), -1));
          view.dispatch(tr);
          focusEditorWithoutScroll();
        };

        initial.deleteBody.addEventListener("mousedown", (event) =>
          event.preventDefault(),
        );
        initial.deleteBody.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          removeMedia();
        });
        initial.mediaBody.addEventListener("error", () => {
          setMediaError(
            initial,
            t(
              "Image could not be loaded: {0}",
              stringValue(currentNode.attrs.src),
            ),
          );
        });
        initial.mediaBody.addEventListener("load", () =>
          setMediaError(initial, null),
        );

        if (viewportManaged) {
          stopViewportObserver = observeNearViewport(
            initial.dom,
            view,
            (isNear) => {
              if (!isNear || near) return;
              near = true;
              writeAttribute(initial, currentNode, documentPath, true);
              stopViewportObserver?.();
              stopViewportObserver = null;
            },
          );
        }

        const ensureSourceBody = (): HTMLTextAreaElement => {
          if (initial.sourceBody) return initial.sourceBody;
          const source = document.createElement("textarea");
          source.rows = 1;
          source.wrap = "soft";
          source.className = "nota-image-source";
          source.spellcheck = false;
          source.autocomplete = "off";
          source.setAttribute("aria-label", "Image Markdown source");
          initial.dom.insertBefore(source, initial.mediaBody);
          initial.sourceBody = source;
          bindSourceBodyEvents(source);
          return source;
        };

        const showSource = (): void => {
          initial.dom.classList.add("is-selected");
          const sourceBody = ensureSourceBody();
          if (!stringValue(currentNode.attrs.alt)) {
            const position = getPos();
            if (position !== undefined) {
              view.dispatch(
                view.state.tr.setNodeMarkup(position, undefined, {
                  ...currentNode.attrs,
                  alt: automaticImageName(stringValue(currentNode.attrs.src)),
                }),
              );
            }
          }
          const sourceValue = imageMarkdownSource(currentNode);
          sourceBody.value = sourceValue;
          resizeImageSource(sourceBody);
          const selection = imageSourceSelectionRange(
            sourceValue,
            currentNode.attrs,
          );
          requestAnimationFrame(() => {
            if (!sourceBody.isConnected) return;
            sourceBody.focus({ preventScroll: true });
            sourceBody.setSelectionRange(selection.start, selection.end);
          });
        };

        initial.mediaBody.addEventListener("mousedown", (event) => {
          if (
            initial.isVideo ||
            !(event instanceof MouseEvent) ||
            event.button !== 0
          )
            return;
          event.preventDefault();
          showSource();
        });

        const commitSource = (returnFocus = false): void => {
          const source = initial.sourceBody;
          if (!source) return;
          const parsed = parseImageMarkdownSource(source.value);
          if (!parsed) {
            const position = getPos();
            if (position === undefined) return;
            const text4 = source.value;
            const transaction = view.state.tr.replaceWith(
              position,
              position + currentNode.nodeSize,
              text4 ? view.state.schema.text(text4) : [],
            );
            transaction.setSelection(
              TextSelection.near(
                transaction.doc.resolve(position + text4.length),
                -1,
              ),
            );
            view.dispatch(transaction);
            if (returnFocus) focusEditorWithoutScroll();
            return;
          }
          const position = getPos();
          if (position === undefined) return;
          view.dispatch(
            view.state.tr.setNodeMarkup(position, undefined, {
              ...currentNode.attrs,
              ...parsed,
            }),
          );
          if (returnFocus) focusEditorWithoutScroll();
        };

        function bindSourceBodyEvents(source: HTMLTextAreaElement): void {
          source.addEventListener("keydown", (event) => {
            if (event.isComposing || event.keyCode === 229) return;
            if (event.key === "Enter") {
              event.preventDefault();
              commitSource(true);
            } else if (event.key === "Escape") {
              event.preventDefault();
              source.value = imageMarkdownSource(currentNode);
              resizeImageSource(source);
              focusEditorWithoutScroll();
            }
          });
          source.addEventListener("input", () => {
            resizeImageSource(source);
            if (source.value.trim() === "") {
              removeMedia();
              return;
            }
            const parsed = parseImageMarkdownSource(source.value);
            if (!parsed) {
              initial.loadGeneration++;
              setMediaError(initial, null);
              initial.mediaBody.hidden = true;
              initial.deleteBody.hidden = true;
              initial.dom.classList.add("has-invalid-source");
              return;
            }
            initial.mediaBody.hidden = false;
            initial.deleteBody.hidden = false;
            initial.dom.classList.remove("has-invalid-source");
            const position = getPos();
            if (position === undefined) return;
            view.dispatch(
              view.state.tr.setNodeMarkup(position, undefined, {
                ...currentNode.attrs,
                ...parsed,
              }),
            );
          });
          source.addEventListener("blur", () => commitSource(false));
          source.addEventListener("blur", () => {
            queueMicrotask(() => {
              if (
                initial.dom.isConnected &&
                !initial.dom.contains(document.activeElement)
              ) {
                initial.dom.classList.remove("is-selected");
              }
            });
          });
        }

        return {
          dom: initial.dom,
          update: (newValueNode: PMNode): boolean => {
            if (isVideoSource(stringValue(newValueNode.attrs.src)) !== isVideo)
              return false;
            currentNode = newValueNode;
            writeAttribute(initial, newValueNode, documentPath, near);
            return true;
          },
          stopEvent: (event) =>
            event.target === initial.sourceBody ||
            event.target === initial.deleteBody ||
            (!initial.isVideo && event.target === initial.mediaBody),

          ignoreMutation: () => true,
          // Programmatic focusAtStart / reload may create a NodeSelection at an
          // image without any user intent. Keep the source editor closed in that
          // case; only an explicit click on the image opens it.
          selectNode: () => {
            initial.dom.classList.remove("is-selected");
          },
          deselectNode: () => {
            initial.dom.classList.remove("is-selected");
            if (initial.sourceBody) {
              initial.sourceBody.value = imageMarkdownSource(currentNode);
              resizeImageSource(initial.sourceBody);
            }
          },
          destroy: () => {
            stopViewportObserver?.();
            stopViewportObserver = null;
          },
        };
      },
  );
}
