import type { ChromeMode, ToolbarMode } from "@/bridge/ipc";

export interface ChromeBaseSettings {
  show_status_bar: boolean;
  show_menu_bar: boolean;
  toolbar: ToolbarMode;
}

export interface ChromePolicy {
  statusBarOpen: boolean;
  menuBarOpen: boolean;
  toolbarMode: ToolbarMode;
  compactStatusBar: boolean;
}

export interface ChromeVisibilityPatch {
  show_status_bar?: boolean;
  show_menu_bar?: boolean;
  toolbar?: ToolbarMode;
}

export function resolveChromePolicy(
  mode: ChromeMode,
  base: ChromeBaseSettings,
): ChromePolicy {
  if (mode === "simplified") {
    return {
      statusBarOpen: true,
      menuBarOpen: true,
      toolbarMode: "hover",
      compactStatusBar: true,
    };
  }

  if (mode === "minimal") {
    return {
      statusBarOpen: false,
      menuBarOpen: true,
      toolbarMode: "never",
      compactStatusBar: false,
    };
  }

  return {
    statusBarOpen: base.show_status_bar,
    menuBarOpen: base.show_menu_bar,
    toolbarMode: base.toolbar,
    compactStatusBar: false,
  };
}

export function visibilityPatchLeavesMode(
  mode: ChromeMode,
  patch: ChromeVisibilityPatch,
): boolean {
  if (mode === "standard") return false;
  return (
    patch.show_status_bar !== undefined ||
    patch.show_menu_bar !== undefined ||
    patch.toolbar !== undefined
  );
}
