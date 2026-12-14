import type { ChromeMode } from "@/bridge/types-settings";

export type SectionId =
  | "general"
  | "editing"
  | "appearance"
  | "filesOutput"
  | "extensions"
  | "shortcuts"
  | "advanced";

export const SETTINGS_SECTION_ORDER: readonly SectionId[] = [
  "general",
  "editing",
  "appearance",
  "filesOutput",
  "extensions",
  "shortcuts",
  "advanced",
];

export interface SettingsVisibilityOptions {
  extensionsEnabled: boolean;
  developerMode: boolean;
}

/**
 * The settings interface mode controls only how much of Preferences is
 * exposed. Advanced settings remain reachable while developer mode is active
 * so they can be turned off from the same page.
 */
export function visibleSettingsSections(
  mode: ChromeMode,
  options: SettingsVisibilityOptions,
): SectionId[] {
  const reduced = new Set<SectionId>();
  if (mode === "simplified") {
    reduced.add("shortcuts");
    reduced.add("advanced");
  } else if (mode === "minimal") {
    reduced.add("filesOutput");
    reduced.add("extensions");
    reduced.add("shortcuts");
    reduced.add("advanced");
  }

  if (options.developerMode) reduced.delete("advanced");

  return SETTINGS_SECTION_ORDER.filter(
    (id) =>
      !reduced.has(id) &&
      (options.extensionsEnabled || id !== "extensions"),
  );
}
