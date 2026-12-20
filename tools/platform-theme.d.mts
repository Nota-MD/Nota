export const SUPPORTED_BUILTIN_UI_STYLES: readonly [
  "adwaita",
  "macos",
  "windows",
];

export function distributionPlatformFamily(buildPlatform: string): string;
export function platformUiStyle(buildPlatform: string): string;
export function bundledUiStyle(
  configuredStyle: string | null | undefined,
  buildPlatform: string,
): string;
export function filterPlatformCss(css: string, allowedStyle: string): string;

export function platformUiCssPlugin(selectedStyle: string): {
  name: string;
  enforce: "pre";
  transform(
    code: string,
    id: string,
  ): { code: string; map: null } | null;
};
