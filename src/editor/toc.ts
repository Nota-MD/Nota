























































import { extractOutline, type OutlineItem } from "@/editor/headings";


export const tocStartMarker = "<!-- nota:toc -->";

export const tocEndMarker = "<!-- /nota:toc -->";







export function isTableOfContentsMarker(source: string): boolean {
  const clean = source.trim();
  return clean === tocStartMarker || clean === tocEndMarker;
}




















export function anchor(text2: string, alreadyUse: Set<string>): string {
  const clean = text2
    .trim()
    .toLowerCase()
    .replace(/[^\p{L}\p{N}\p{M}\s_-]/gu, "")
    .replace(/\s+/g, "-");
  const bottom = clean === "" ? "section" : clean;

  let name3 = bottom;
  for (let n = 1; alreadyUse.has(name3); n++) name3 = `${bottom}-${n}`;
  alreadyUse.add(name3);
  return name3;
}















export function generateTableOfContents(headings: readonly OutlineItem[]): string | null {
  if (headings.length === 0) return null;
  const mostLight = Math.min(...headings.map((t) => t.level));
  const alreadyUse = new Set<string>();
  return headings
    .map((t) => {
      const shrinkEnter = "  ".repeat(Math.max(0, t.level - mostLight));
      const name3 = t.text.replace(/[[\]]/g, "\\$&");
      return `${shrinkEnter}- [${name3}](#${anchor(t.text, alreadyUse)})`;
    })
    .join("\n");
}












export function tocBlockText(columnTable: string): string {
  return `${tocStartMarker}\n\n${columnTable}\n\n${tocEndMarker}`;
}










export function computeTableOfContentsBlock(markdown: string, strict: boolean): string | null {
  const columnTable = generateTableOfContents(extractOutline(markdown, strict));
  return columnTable === null ? null : tocBlockText(columnTable);
}












export function findTableOfContentsBlock(markdown: string): { from: number; to: number } | null {
  const from = markdown.indexOf(tocStartMarker);
  if (from === -1) return null;
  const tailStart = markdown.indexOf(tocEndMarker, from + tocStartMarker.length);
  if (tailStart === -1) return null;
  return { from, to: tailStart + tocEndMarker.length };
}







export function replaceTableOfContentsBlock(markdown: string, newValueBlock: string): string | null {
  const range = findTableOfContentsBlock(markdown);
  if (!range) return null;
  return markdown.slice(0, range.from) + newValueBlock + markdown.slice(range.to);
}
