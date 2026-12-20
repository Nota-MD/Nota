import type { NotaCoreHost } from "@nota-md/core/editor/core-host";
import { t } from "@/i18n";
import { scopeDocThemeCss, scopeExportedDocThemeCss } from "@/styles/doc-theme";
import { debugEvent } from "./debug-log";
import { api } from "./ipc";

/** Tauri-backed services for the detached editor core. */
export const notaCoreHost: NotaCoreHost = {
  translate: (source, ...parameters) => t(source, ...parameters),
  debug: debugEvent,
  spellCheck: (language, words) => api.spell.check(language, words),
  imageDataUrl: (path) => api.image.dataUrl(path),
  scopeThemeCss: (css, surface) =>
    surface === "export"
      ? scopeExportedDocThemeCss(css)
      : scopeDocThemeCss(css),
};
