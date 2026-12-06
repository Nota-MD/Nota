













































import type { ViewMode } from "@/bridge/ipc";











export const markdownExtensions: readonly string[] = [
  "md",
  "markdown",
  "mdown",
  "mkd",
  "mdx",
  "txt",
];













export const LARGE_TEXT_THRESHOLD = 200_000;


export function extension(path: string): string {
  const name3 = path.split(/[/\\]/).pop() ?? "";
  const point = name3.lastIndexOf(".");


  if (point <= 0) return "";
  return name3.slice(point + 1).toLowerCase();
}


export function isMarkdownExtension(path: string): boolean {
  return markdownExtensions.includes(extension(path));
}


export type TextItemType = "markdown" | "text";

export function recognizeTextItemType(path: string): TextItemType {
  return isMarkdownExtension(path) ? "markdown" : "text";
}


export function isLargeText(characterCount: number): boolean {
  return characterCount > LARGE_TEXT_THRESHOLD;
}










export type FileKindReason = "text" | "large";







export function fileKindReason(
  path: string | null,
  characterCount: number,
): FileKindReason | null {
  if (path !== null && recognizeTextItemType(path) === "text") return "text";
  if (isLargeText(characterCount)) return "large";
  return null;
}














export function actualMode(
  preference: ViewMode,
  reason: FileKindReason | null,
): ViewMode {
  return reason === null ? preference : "source";
}
