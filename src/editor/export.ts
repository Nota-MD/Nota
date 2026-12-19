

















































import { createEditor } from "@/editor/create";
import { isMathCodeLanguage } from "@/editor/math-code";
import { cachedMathJaxCss } from "@/editor/mathjax-runtime";
import { isTableOfContentsMarker, anchor } from "@/editor/toc";
import { applyGithubDocsToExport } from "@/editor/github-docs";
import { coreTranslate as t } from "./core-host";
import { coreScopeThemeCss } from "./core-host";

export interface exportOptions {













  styled: boolean;

  themeCss?: string;





  includeHtmlPreviews?: boolean;






  lightOutput?: boolean;








  title: string;
}





const externalShellOpenHead = '<div class="editor-mount typora-export-content"><div class="milkdown"><div class="ProseMirror">';
const externalShellJoinTail = "</div></div></div>";












const notaClassPrefix = /^nota-/;
















const attributesToRemove = [
  "data-srcmark",
  "contenteditable",
  "spellcheck",
  "translate",










  "data-state",
  "data-type",
  "data-value",
];



















const wholeBlockSelectorsToRemove = [



  ".nota-html-source",
  ".nota-html-source-toggle",
  ".nota-image-source",
  ".nota-media-delete",
  ".nota-media-error",


  ".nota-code-gutter",

  ".nota-code-lang-wrap",









  ".nota-code-preview",





  ".nota-math-panel",

  ".nota-math-preview",


  ".nota-diagram-bar",


  ".nota-diagram-source",
  ".nota-diagram-source-shell",


  ".nota-diagram-note-btn",
];





















async function equalExceptionStepRender(pm: Element): Promise<void> {
  const limitMilliSeconds = 5000;
  const start4 = performance.now();
  while (performance.now() - start4 < limitMilliSeconds) {
    if (
      !pm.querySelector('.nota-diagram-preview[data-state="loading"]') &&
      !pm.querySelector('.nota-math-render[data-state="loading"]') &&
      !pm.querySelector('.nota-math-preview[data-state="loading"]') &&
      !pm.querySelector('.nota-code-math-preview[data-state="loading"]') &&
      !pm.querySelector('.nota-html-render[data-state="loading"]') &&
      !pm.querySelector('img[data-nota-local-image="true"]')
    ) {
      return;
    }
    await new Promise((r) => setTimeout(r, 30));
  }
}









function makeTaskListsSemantic(pm: Element): void {
  for (const item of pm.querySelectorAll<HTMLElement>(
    'li[data-item-type="task"]',
  )) {
    const checked = item.dataset.checked === "true";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.disabled = true;
    if (checked) checkbox.setAttribute("checked", "");
    item.classList.add("task-list-item");
    if (checked) item.classList.add("task-list-item-checked");
    item.prepend(checkbox, document.createTextNode(" "));
    item.removeAttribute("data-item-type");
    item.removeAttribute("data-checked");
  }
}

function pinExportedImageSizes(pm: Element): void {
  for (const image of pm.querySelectorAll<HTMLImageElement>("img[width]")) {
    const width = image.getAttribute("width")?.trim();
    if (!width) continue;
    image.style.width = /^\d+(?:\.\d+)?$/.test(width) ? `${width}px` : width;
    image.style.maxWidth = "100%";
    const height = image.getAttribute("height")?.trim();
    image.style.height = height
      ? /^\d+(?:\.\d+)?$/.test(height)
        ? `${height}px`
        : height
      : "auto";
  }
}

function declaredThemeMathFont(css: string | undefined): string | null {
  if (!css) return null;
  const match =
    /--font-math\s*:\s*([^;}]+)/i.exec(css) ??
    /--math-font\s*:\s*([^;}]+)/i.exec(css);
  return match?.[1]?.trim() || null;
}

async function removeBody(
  markdown: string,
  includeHtmlPreviews = false,
  themeCss?: string,
): Promise<string> {
  const root = document.createElement("div");
  root.setAttribute(
    "style",
    "position:fixed;left:-99999px;top:0;width:800px;visibility:hidden;pointer-events:none",
  );
  const mathFont = declaredThemeMathFont(themeCss);
  if (mathFont) root.style.setProperty("--font-math", mathFont);









  root.setAttribute("data-ui-mode", "light");
  document.body.appendChild(root);

  let fragment = "";
  try {
    const handle = await createEditor({
      root,
      initialMarkdown: markdown,
      readOnly: true,
    });
    const pm = root.querySelector(".ProseMirror");
    if (pm) {


      await equalExceptionStepRender(pm);
      applyGithubDocsToExport(pm);
      makeTaskListsSemantic(pm);
      pinExportedImageSizes(pm);




      for (const sel of wholeBlockSelectorsToRemove) {
        if (sel === ".nota-code-preview" && includeHtmlPreviews) continue;
        pm.querySelectorAll(sel).forEach((n) => n.remove());
      }

      if (includeHtmlPreviews) {
        for (const preview of pm.querySelectorAll<HTMLElement>(".nota-code-preview")) {
          const frame = preview.querySelector("iframe");
          if (preview.hidden || !frame?.getAttribute("srcdoc")) {
            preview.remove();
            continue;
          }
          preview.setAttribute(
            "style",
            "height:240px;margin-top:8px;border:1px solid #d6d6d6;border-radius:5px;overflow:hidden;background:#fff",
          );
          frame.setAttribute(
            "style",
            "display:block;width:100%;height:100%;border:0;background:#fff",
          );
        }
      }

























      for (const pre of pm.querySelectorAll("pre")) {
        const code = pre.querySelector("code");
        if (!code) continue;
        const language = pre.getAttribute("data-language") ?? "";
        if (isMathCodeLanguage(language)) {
          const wrap = pre.closest(".nota-code-wrap");
          const rendered = wrap?.querySelector(".nota-code-math-render");
          const math = document.createElement("div");
          math.className = "md-math-code";
          if (rendered) math.append(...Array.from(rendered.cloneNode(true).childNodes));
          else math.textContent = code.textContent ?? "";
          if (wrap) wrap.replaceWith(math);
          else pre.replaceWith(math);
          continue;
        }
        if (language) code.setAttribute("class", `language-${language}`);
        const meta = pre.getAttribute("data-meta");
        if (meta) code.setAttribute("data-meta", meta);
        pre.removeAttribute("data-language");
        pre.removeAttribute("data-meta");
        code.removeAttribute("style");
        code.removeAttribute("aria-hidden");


        pre.replaceChildren(code);
      }











      for (const wrap of pm.querySelectorAll(".nota-code-wrap")) {
        wrap.replaceWith(...Array.from(wrap.childNodes));
      }









      for (const n of pm.querySelectorAll('[data-type="html-block"]')) {
        if (isTableOfContentsMarker(n.getAttribute("data-value") ?? "")) n.remove();
      }













      for (const br of pm.querySelectorAll("br.ProseMirror-trailingBreak")) br.remove();

      for (const slot of pm.querySelectorAll(".nota-live-toc-slot")) {
        for (const child of Array.from(slot.childNodes)) {
          if (
            child instanceof Element &&
            child.classList.contains("nota-live-toc")
          ) {
            continue;
          }
          child.remove();
        }
      }

      const exportRetainedClass = new Set([
        "nota-diagram",
        "nota-diagram-preview",
        "nota-diagram-note",
        "nota-diagram-note-title",
        "nota-html-render",
    "nota-diagram-note-detail",
    "nota-github-alert",
    "nota-github-alert-note",
    "nota-github-alert-abstract",
    "nota-github-alert-info",
    "nota-github-alert-todo",
    "nota-github-alert-tip",
    "nota-github-alert-important",
    "nota-github-alert-success",
    "nota-github-alert-question",
    "nota-github-alert-warning",
    "nota-github-alert-caution",
    "nota-github-alert-failure",
    "nota-github-alert-danger",
    "nota-github-alert-bug",
    "nota-github-alert-example",
    "nota-github-alert-quote",
    "nota-github-alert-marker",
    "nota-github-alert-marker-note",
    "nota-github-alert-marker-abstract",
    "nota-github-alert-marker-info",
    "nota-github-alert-marker-todo",
    "nota-github-alert-marker-tip",
    "nota-github-alert-marker-important",
    "nota-github-alert-marker-success",
    "nota-github-alert-marker-question",
    "nota-github-alert-marker-warning",
    "nota-github-alert-marker-caution",
    "nota-github-alert-marker-failure",
    "nota-github-alert-marker-danger",
    "nota-github-alert-marker-bug",
    "nota-github-alert-marker-example",
    "nota-github-alert-marker-quote",
    "nota-image",
    "nota-video",
    "nota-live-toc",
    "nota-live-toc-title",
    "nota-live-toc-list",
    "nota-live-toc-item",
    "nota-live-toc-slot",
    "nota-smart-hide",
    "task-list-item",
    "task-list-item-checked",
        ...(includeHtmlPreviews ? ["nota-code-preview", "nota-code-preview-frame"] : []),
      ]);
      for (const n of [pm, ...pm.querySelectorAll("*")]) {
        const keepActive = [...n.classList].filter(
          (c) => !notaClassPrefix.test(c) || exportRetainedClass.has(c),
        );
        if (keepActive.length) n.setAttribute("class", keepActive.join(" "));
        else n.removeAttribute("class");
        for (const a of attributesToRemove) n.removeAttribute(a);
      }









      const alreadyUseAnchor = new Set<string>();
      for (const h of pm.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
        h.setAttribute("id", anchor(h.textContent ?? "", alreadyUseAnchor));
      }

      fragment = pm.innerHTML;
    }
    handle.destroy();
  } finally {


    root.remove();
  }
  return fragment;
}


const exportBaseStyles = [
  "html, body { margin: 0; }",
  'body { background: var(--doc-bg, #fff); color: var(--doc-fg, #1a1a1a); }',
  ".editor-pane { overflow: visible; }",
  `@media print {
    html, body {
      width: auto !important;
      height: auto !important;
      min-height: 0 !important;
      overflow: visible !important;
      background: #fff !important;
      color: #000 !important;
    }
    body.editor-pane,
    .editor-mount,
    .editor-mount .milkdown,
    .editor-mount .ProseMirror {
      display: block !important;
      position: static !important;
      flex: none !important;
      width: auto !important;
      max-width: none !important;
      height: auto !important;
      min-height: 0 !important;
      overflow: visible !important;
    }
    .editor-mount .milkdown,
    .editor-mount .ProseMirror {
      margin: 0 !important;
      padding: 0 !important;
    }
    p, li { orphans: 3; widows: 3; }
    .editor-mount .ProseMirror ul {
      list-style: disc outside !important;
      padding-inline-start: 1.5em !important;
    }
    .editor-mount .ProseMirror ol {
      list-style: decimal outside !important;
      padding-inline-start: 1.5em !important;
    }
    .editor-mount .ProseMirror li:not(.task-list-item)::before {
      content: none !important;
      display: none !important;
    }
    .editor-mount .ProseMirror li.task-list-item {
      list-style: none !important;
    }
    .editor-mount .ProseMirror .nota-image {
      display: flex !important;
      margin-inline: auto !important;
    }
    .editor-mount .ProseMirror .nota-image > img {
      margin-inline: auto;
    }
    h1, h2, h3, h4, h5, h6 {
      break-after: avoid-page;
      page-break-after: avoid;
    }
    img, svg, video, .nota-diagram-preview, .nota-math-block {
      break-inside: avoid-page;
      page-break-inside: avoid;
    }
    thead { display: table-header-group; }
    tr { break-inside: avoid-page; page-break-inside: avoid; }
    pre {
      overflow: visible !important;
      white-space: pre-wrap !important;
      overflow-wrap: anywhere;
    }
    pre code { white-space: inherit !important; }
  }`,
  ".md-math-code { margin: 30px 0; padding: 22px 18px; border: 1px solid var(--border); border-radius: var(--radius); background: var(--bg-subtle); overflow-x: auto; text-align: center; }",
  "li.task-list-item { list-style: none; }",
  "li.task-list-item > input[type='checkbox'] { margin: 0 0.45em 0 -1.35em; vertical-align: middle; }",
  "li.task-list-item-checked > p:first-child { color: var(--fg-muted); text-decoration: line-through; }",
  ".md-math-code mjx-container[display='true'] { margin: 0; }",
  "mjx-container { display: inline-block; max-width: none; color: inherit; }",
  "mjx-container[display='true'] { display: block; margin: 0.55em 0; text-align: center; }",
  "mjx-container svg { display: inline; max-width: none; }",
  ".nota-math-result { display: inline-flex; flex-direction: column; align-items: center; vertical-align: middle; }",
  ".nota-math-result-display { display: flex; width: 100%; }",
  ".nota-math-error-message { padding: 0 0.18em; background: #ffff00; color: #cc0000; font-family: var(--font-math); line-height: 1.25; white-space: pre-wrap; }",
  "mjx-container [data-mml-node='merror'] { fill: #cc0000; stroke: #cc0000; }",
  "mjx-container [data-mml-node='merror'] rect[data-background] { fill: #ffff00; stroke: none; }",
  ".nota-diagram-preview { text-align: center; }",
  ".nota-diagram-preview svg { display: block; margin: 0 auto; }",
].join("\n");


const lightPrintStyles = [
  ":root, html, body { color-scheme: only light; }",
  "html, body { background: #fff !important; color: #1a1a1a !important; }",
].join("\n");


function convertMeaningText(s: string): string {
  return s
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}


export async function exportHtml(markdown: string, opts: exportOptions): Promise<string> {
  const body = await removeBody(
    markdown,
    opts.includeHtmlPreviews === true,
    opts.themeCss,
  );

  const styleBlocks: string[] = [];
  if (opts.styled) {


























    const [themeBase, editorArea, inlineLayer, blockLevelLayer, alertLayer, diagramStyle, videoStyle] = await Promise.all([
      import("@/styles/theme/base.css?inline"),
      import("@/styles/editor.css?inline"),
      import("@/styles/editor-inline.css?inline"),
      import("@/styles/editor-blocks.css?inline"),
      import("@/styles/github-alert.css?inline"),
      import("@/styles/diagram.css?inline"),
      import("@/styles/video.css?inline"),
    ]);
    styleBlocks.push(
      themeBase.default,
      editorArea.default,
      inlineLayer.default,
      blockLevelLayer.default,
      alertLayer.default,
      diagramStyle.default,
      videoStyle.default,
    );
    if (opts.themeCss) {


      const limitFieldAfter = coreScopeThemeCss(opts.themeCss, "export");





      if (limitFieldAfter) styleBlocks.push(limitFieldAfter);
    }
    if (body.includes('jax="CHTML"')) {
      const mathStyle = cachedMathJaxCss();
      if (mathStyle) styleBlocks.push(mathStyle);
    }
  }


  styleBlocks.push(exportBaseStyles);
  if (opts.lightOutput) styleBlocks.push(lightPrintStyles);




  const documentBody = opts.styled ? externalShellOpenHead + body + externalShellJoinTail : body;
  const headStyle = opts.styled ? `<style>\n${styleBlocks.join("\n")}\n</style>\n` : "";

  return [
    "<!DOCTYPE html>",
    `<html lang="zh-CN"${opts.lightOutput ? ' data-nota-output="print"' : ""}>`,
    "<head>",
    '<meta charset="utf-8">',
    '<meta name="viewport" content="width=device-width, initial-scale=1">',
    `<title>${convertMeaningText(opts.title)}</title>`,
    headStyle + "</head>",
    opts.styled
      ? `<body class="editor-pane typora-export${opts.lightOutput ? " typora-print" : ""}">${documentBody}</body>`
      : `<body>${documentBody}</body>`,
    "</html>",
    "",
  ].join("\n");
}


export function defaultExportName(title: string, ext: string): string {
  const bottom = title.replace(/\.(md|markdown|mdx|mdown|mkd|txt)$/i, "");
  return `${bottom || t("Untitled")}.${ext}`;
}
