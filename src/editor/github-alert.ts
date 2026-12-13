







import { Plugin, PluginKey, type EditorState } from "@milkdown/kit/prose/state";
import type { Node as PMNode } from "@milkdown/kit/prose/model";
import { Decoration, DecorationSet } from "@milkdown/kit/prose/view";
import { $prose } from "@milkdown/kit/utils";

export const gitHubNoticeType = [
  "note",
  "abstract",
  "info",
  "todo",
  "tip",
  "important",
  "success",
  "question",
  "warning",
  "caution",
  "failure",
  "danger",
  "bug",
  "example",
  "quote",
] as const;
export type GitHubNotice = (typeof gitHubNoticeType)[number];

const githubNoticePresentation: Readonly<
  Record<GitHubNotice, { icon: number; label: string }>
> = {
  note: { icon: 0x24d8, label: "Note" },
  abstract: { icon: 0xb6, label: "Abstract" },
  info: { icon: 0x2139, label: "Info" },
  todo: { icon: 0x2610, label: "Todo" },
  tip: { icon: 0x2726, label: "Tip" },
  important: { icon: 0x203c, label: "Important" },
  success: { icon: 0x2713, label: "Success" },
  question: { icon: 0x3f, label: "Question" },
  warning: { icon: 0x26a0, label: "Warning" },
  caution: { icon: 0x26d4, label: "Caution" },
  failure: { icon: 0xd7, label: "Failure" },
  danger: { icon: 0x21, label: "Danger" },
  bug: { icon: 0x25c6, label: "Bug" },
  example: { icon: 0x25a6, label: "Example" },
  quote: { icon: 0x275d, label: "Quote" },
};

export const gitHubNoticeAlias: Readonly<Record<string, GitHubNotice>> = {
  note: "note",
  abstract: "abstract",
  summary: "abstract",
  tldr: "abstract",
  info: "info",
  todo: "todo",
  tip: "tip",
  hint: "tip",
  important: "important",
  success: "success",
  check: "success",
  done: "success",
  question: "question",
  help: "question",
  faq: "question",
  warning: "warning",
  caution: "caution",
  attention: "warning",
  failure: "failure",
  fail: "failure",
  missing: "failure",
  danger: "danger",
  error: "danger",
  bug: "bug",
  example: "example",
  quote: "quote",
  cite: "quote",
};

const noticeMark = /^\[!([A-Za-z][A-Za-z0-9_-]*)\](?:\s+.*)?$/;

/** Recognize Obsidian callouts and GitHub alerts, including optional titles. */
export function recognizeDistinguishGitHubNotice(value2: string): GitHubNotice | null {
  const firstLine = value2.split(/\r?\n/, 1)[0]!.trim();
  const match = noticeMark.exec(firstLine);
  return match ? (gitHubNoticeAlias[match[1]!.toLowerCase()] ?? null) : null;
}

/** Which GitHub Alert a blockquote represents, if any. */
export function gitHubAlertOf(node: PMNode): GitHubNotice | null {
  if (node.type.name !== "blockquote") return null;
  const first = node.firstChild;
  if (!first || first.type.name !== "paragraph") return null;
  return recognizeDistinguishGitHubNotice(first.textContent);
}

export function createGitHubAlertDecorations(state: EditorState): DecorationSet {
  const { doc, selection } = state;
  const decoration: Decoration[] = [];
  doc.descendants((node, pos) => {
    const type = gitHubAlertOf(node);
    if (!type) return;
    const firstParagraph = node.firstChild;
    if (!firstParagraph) return;
    const titleStart = pos + 1;
    const titleSource = firstParagraph.textContent.trimStart();
    const rawMarker = /^\[![^\]]+\]/.exec(titleSource)?.[0] ?? "";
    const markerStart = pos + 2 + firstParagraph.textContent.length - titleSource.length;
    const markerEnd = markerStart + rawMarker.length;
    const titleEditing =
      selection.$from.parent === firstParagraph &&
      selection.from <= markerEnd &&
      selection.to >= markerStart;
    decoration.push(
      Decoration.node(pos, pos + node.nodeSize, {
        class: `nota-github-alert nota-github-alert-${type}${
          titleEditing ? " nota-github-alert-editing-title" : ""
        }`,
        "data-github-alert": type,
      }),
    );
    decoration.push(
      Decoration.node(titleStart, titleStart + firstParagraph.nodeSize, {
        class: "nota-github-alert-title",
      }),
    );
    const firstToken = firstParagraph.firstChild;
    if (firstToken?.isText) {
      const text2 = firstToken.text ?? "";
      const beforeGuideWhitespace = text2.length - text2.trimStart().length;
      const markLengthDegree = rawMarker.length;
      decoration.push(
        Decoration.inline(pos + 2 + beforeGuideWhitespace, pos + 2 + beforeGuideWhitespace + markLengthDegree, {
          class: `nota-github-alert-marker nota-github-alert-marker-${type}`,
          "data-github-alert-label": type,
        }),
      );
    }
    if (titleEditing) {
      decoration.push(
        Decoration.widget(
          markerStart,
          () => {
            const presentation = githubNoticePresentation[type];
            const label = document.createElement("span");
            label.className = `nota-github-alert-editing-label nota-github-alert-editing-label-${type}`;
            label.setAttribute("aria-hidden", "true");
            const icon = document.createElement("span");
            icon.className = "nota-github-alert-editing-label-icon";
            icon.textContent = String.fromCodePoint(presentation.icon);
            const title = document.createElement("span");
            title.className = "nota-github-alert-editing-label-title";
            title.textContent = presentation.label;
            label.append(icon, title);
            return label;
          },
          {
            key: `nota-github-alert-label:${type}`,
            side: -1,
            ignoreSelection: true,
            stopEvent: () => true,
          },
        ),
      );
    }
  });
  return DecorationSet.create(doc, decoration);
}

const pluginKey = new PluginKey<DecorationSet>("nota-github-alert");




export const gitHubNoticePlugin = $prose(
  () =>
    new Plugin<DecorationSet>({
      key: pluginKey,
      state: {
        init: (_ConfigurePlace, state) => createGitHubAlertDecorations(state),
        apply: (tr, oldValue, _OldValueState, newValueState) =>
          tr.docChanged || tr.selectionSet ? createGitHubAlertDecorations(newValueState) : oldValue,
      },
      props: {
        decorations(state) {
          return pluginKey.getState(state);
        },
      },
    }),
);
