export type NotaCoreDebugScope =
  | "startup"
  | "editor"
  | "document"
  | "theme"
  | "update"
  | "plugin"
  | "ui";

export type NotaCoreThemeSurface = "editor" | "export";

export type NotaCoreDebugDetail =
  | string
  | number
  | boolean
  | null
  | undefined;

export interface NotaCoreHost {
  translate?: (
    source: string,
    ...parameters: Array<string | number>
  ) => string;
  debug?: (
    scope: NotaCoreDebugScope,
    event: string,
    details?: Record<string, NotaCoreDebugDetail>,
  ) => void;
  spellCheck?: (language: string, words: string[]) => Promise<number[]>;
  imageDataUrl?: (path: string) => Promise<string>;
  scopeThemeCss?: (css: string, surface?: NotaCoreThemeSurface) => string;
}

let activeHost: NotaCoreHost = {};

export function configureNotaCoreHost(host: NotaCoreHost | undefined): void {
  if (host) activeHost = host;
}

export function activeNotaCoreHost(): NotaCoreHost {
  return activeHost;
}

export function coreTranslate(
  source: string,
  ...parameters: Array<string | number>
): string {
  const sentence = activeHost.translate?.(source, ...parameters) ?? source;
  if (parameters.length === 0) return sentence;
  return sentence.replace(/\{(\d+)\}/g, (whole, index: string) => {
    const value = parameters[Number(index)];
    return value === undefined ? whole : String(value);
  });
}

export function debugEvent(
  scope: NotaCoreDebugScope,
  event: string,
  details?: Record<string, NotaCoreDebugDetail>,
): void {
  activeHost.debug?.(scope, event, details);
}

export async function coreSpellCheck(
  language: string,
  words: string[],
): Promise<number[]> {
  return activeHost.spellCheck?.(language, words) ?? [];
}

export async function coreImageDataUrl(path: string): Promise<string> {
  if (!activeHost.imageDataUrl) {
    throw new Error("The Nota Core host does not provide imageDataUrl");
  }
  return activeHost.imageDataUrl(path);
}

export function coreScopeThemeCss(
  css: string,
  surface: NotaCoreThemeSurface = "editor",
): string {
  return activeHost.scopeThemeCss?.(css, surface) ?? css;
}
