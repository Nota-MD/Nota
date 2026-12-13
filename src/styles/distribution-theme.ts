import { parseAccent } from "./accent";

export type UiPlatform = "linux" | "macos" | "windows";

export interface DistributionThemeBranding {
  primaryColor?: string | null;
  uiStyle?: string | null;
  lockUiStyle?: boolean | null;
}

const PLATFORM_UI_STYLE: Record<UiPlatform, string> = {
  linux: "adwaita",
  macos: "macos",
  windows: "windows",
};

export function platformUiStyle(platform: UiPlatform): string {
  return PLATFORM_UI_STYLE[platform];
}

export function uiPlatform(userAgent: string): UiPlatform {
  if (/Macintosh|Mac OS X/i.test(userAgent)) return "macos";
  if (/Windows/i.test(userAgent)) return "windows";
  return "linux";
}

export function distributionDefaultUiStyle(
  branding: DistributionThemeBranding,
  platform: UiPlatform,
): string {
  const configured = branding.uiStyle?.trim();
  if (!configured || configured === "auto" || configured === "platform") {
    return platformUiStyle(platform);
  }
  return configured;
}

/**
 * A distribution color is branding for its default UI style. It must not leak
 * into another bundled style when the user switches to it.
 */
export function scopedDistributionAccent(
  configuredAccent: string,
  activeStyle: string,
  branding: DistributionThemeBranding,
  platform: UiPlatform,
): string | null {
  const selected = configuredAccent.trim() ? parseAccent(configuredAccent) : null;
  const branded = branding.primaryColor ? parseAccent(branding.primaryColor) : null;
  if (!branded) return selected;

  const isBrandedColor = selected === null || selected === branded;
  if (isBrandedColor && activeStyle !== distributionDefaultUiStyle(branding, platform)) {
    return null;
  }
  return selected ?? branded;
}
