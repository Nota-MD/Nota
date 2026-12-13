































import type { DocFont, DocumentSettings } from "@/bridge/types";












const fontFamilyStacks: Record<DocFont, string> = {
  sans: 'system-ui, "Noto Sans CJK SC", "Source Han Sans SC", "PingFang SC", "Microsoft YaHei", sans-serif',
  serif: 'Georgia, "Noto Serif CJK SC", "Source Han Serif SC", "Times New Roman", "Microsoft YaHei", "SimHei", sans-serif',



  mono: "var(--font-mono)",
};


export const LINE_HEIGHT_RANGE = { min: 100, max: 300 } as const;

export const PARAGRAPH_GAP_RANGE = { min: 0, max: 300 } as const;

export const FONT_SIZE_RANGE = { min: 80, max: 200 } as const;


function clampToRange(
  value: number,
  range: { min: number; max: number },
): number {
  const whole = Math.round(value);
  if (!Number.isFinite(whole)) return range.max;
  return Math.min(range.max, Math.max(range.min, whole));
}








export function documentTypographyVars(
  document: DocumentSettings | undefined,
): Record<string, string> {
  if (!document) return {};
  const styles: Record<string, string> = {};
  if (document.custom_line_height) {

    styles["--doc-line-height"] = roundToHundredths(
      clampToRange(document.line_height, LINE_HEIGHT_RANGE) / 100,
    );
  }
  if (document.custom_paragraph_gap) {
    styles["--doc-para-gap"] = `${roundToHundredths(
      clampToRange(document.paragraph_gap, PARAGRAPH_GAP_RANGE) / 100,
    )}em`;
  }
  if (document.custom_font) {
    styles["--font-doc"] =
      fontFamilyStacks[document.font] ?? fontFamilyStacks.sans;
  }
  if (document.custom_font_size) {
    styles["--doc-font-size"] = `${roundToHundredths(
      clampToRange(document.font_size, FONT_SIZE_RANGE) / 100,
    )}em`;
  }
  return styles;
}


function roundToHundredths(value: number): string {
  return String(Math.round(value * 100) / 100);
}
