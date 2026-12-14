import type { ToolbarMode } from "@/bridge/ipc";

export interface ChromeBaseSettings {
  show_status_bar: boolean;
  show_menu_bar: boolean;
  toolbar: ToolbarMode;
}

export interface ChromePolicy {
  statusBarOpen: boolean;
  menuBarOpen: boolean;
  toolbarMode: ToolbarMode;
}

/**
 * Application shell visibility is controlled only by its explicit settings.
 * Settings interface mode affects which Preferences pages are exposed and
 * must not hide menus, toolbars, sidebars, tabs, or docks.
 */
export function resolveChromePolicy(base: ChromeBaseSettings): ChromePolicy {
  return {
    statusBarOpen: base.show_status_bar,
    menuBarOpen: base.show_menu_bar,
    toolbarMode: base.toolbar,
  };
}
