export type ImageInsertSource =
  | { kind: "path"; path: string }
  | { kind: "url"; url: string }
  | { kind: "base64"; data: string; ext?: string | null };

/** An address that can be shown immediately while placement finishes. */
export function provisionalImageSource(source: ImageInsertSource): string | null {
  if (source.kind === "path") return source.path;
  if (source.kind === "url") return source.url;
  return null;
}
