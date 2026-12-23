import type { Settings } from "@/bridge/ipc";
import type { exportPageLayout } from "@nota-md/core/editor/export";

export interface BrowserPrintMargins {
  topMm: number;
  rightMm: number;
  bottomMm: number;
  leftMm: number;
}

const MAX_MARGIN_PX = 400;
const MIN_CONTENT_WIDTH = 320;
const MAX_CONTENT_WIDTH = 1200;
const DEFAULT_CONTENT_WIDTH = 680;

function clampMargin(value: number | undefined): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(MAX_MARGIN_PX, Math.max(0, value ?? 0));
}

function clampScale(value: number | undefined): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(3, Math.max(0.5, value ?? 1));
}

function clampContentWidth(value: number | undefined): number {
  if (!Number.isFinite(value)) return DEFAULT_CONTENT_WIDTH;
  return Math.min(
    MAX_CONTENT_WIDTH,
    Math.max(MIN_CONTENT_WIDTH, value as number),
  );
}

export function documentExportLayout(
  settings: Settings | null | undefined,
): exportPageLayout {
  const scale = clampScale((settings?.appearance.zoom ?? 100) / 100);
  const contentWidth = clampContentWidth(settings?.content_width);
  if (!settings?.limit_page_margin) return { scale, contentWidth };
  return {
    scale,
    contentWidth,
    margins: {
      top: clampMargin(settings.page_margin_top),
      right: clampMargin(settings.page_margin_right),
      bottom: clampMargin(settings.page_margin_bottom),
      left: clampMargin(settings.page_margin_left),
    },
  };
}

export function browserPrintMargins(
  layout: exportPageLayout,
): BrowserPrintMargins | undefined {
  const margins = layout.margins;
  if (!margins) return undefined;
  const millimeters = (pixels: number): number => pixels * 25.4 / 96;
  return {
    topMm: millimeters(margins.top),
    rightMm: millimeters(margins.right),
    bottomMm: millimeters(margins.bottom),
    leftMm: millimeters(margins.left),
  };
}
