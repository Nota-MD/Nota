





























import { useEffect, useMemo, useRef, useState } from "react";

import type { UnlistenFn } from "@/bridge/platform";

import {
  api,
  on,
  events,
  type DocId,
  type DocThemeInfo,
  type MenuBarRenderer,
  type ToolbarMode,
  type ViewMode,
} from "@/bridge/ipc";
import type { CommandState } from "@nota-md/core/editor/command-state";
import { useLanguage } from "@/i18n";
import { accelSig, buildAccelIndex, eventAccel, isOutsideEditor } from "@/ui/accel";
import {
  isDeveloperToolsShortcut,
  shouldBlockBrowserShortcut,
} from "@/ui/browser-shortcuts";
import { walkMenuItems, type MenuItemSpec, type MenuSpec } from "@/ui/commands";
import { buildNativeTree, nativeMenuPayloadKey } from "@/ui/nativeMenu";












const hostFormatKey: Readonly<Record<string, string>> = {
  bold: "fmt.bold",
  italic: "fmt.italic",
};







const cutPasteBoardKey = new Set(["edit.copy", "edit.cut", "edit.paste", "edit.pastePlain"]);

export interface MenuWiring {










  menus: readonly MenuSpec[];





  menuHandlers: Record<string, () => void>;
  activeId: DocId | null;

  commandState: CommandState | null;

  view: {
    sidebarOpen: boolean;
    sidebarTab: string;
    dockOpen: boolean;

    toolbarMode: ToolbarMode;
    statusBarOpen: boolean;

    menuBarOpen: boolean;
    viewMode: ViewMode;

    focusMode: boolean;








    forceFocus: boolean;
    typewriter: boolean;

    readOnly: boolean;




    fullscreen: boolean;





    alwaysOnTop: boolean;
  };
  themes: DocThemeInfo[];
  documentTheme: string;

  menuRenderer: MenuBarRenderer;





  onNativePick: (id: string) => void;
  /** Developer mode permits the explicit DevTools command and developer chords. */
  developerMode: boolean;
  /** Recording assistant shortcuts and menu entries are available only here. */
  recordingAssistant: boolean;
  recordingActive: boolean;
  recordingAvailable: boolean;
  /** Allow WebView-native browser shortcuts in developer mode. */
  webviewDefaultShortcuts: boolean;
}

export interface MenuState {

  disabledCommands: Set<string>;

  menuChecks: Record<string, boolean>;

  usingNativeMenu: boolean;
}

/**
 * Whether the shell should use zen (immersive) chrome hiding.
 *
 * Focus mode collapses the shell. Full screen remains a window state and does
 * not change the selected chrome mode.
 */
export function zenChromeActive(focusMode: boolean): boolean {
  return focusMode;
}

















const cursorCondition: Record<string, (s: CommandState) => boolean> = {
  "para.tableRowAbove": (s) => s.inTable,
  "para.tableRowBelow": (s) => s.inTable,
  "para.tableColLeft": (s) => s.inTable,
  "para.tableColRight": (s) => s.inTable,
  "para.tableMoveRowUp": (s) => s.inTable,
  "para.tableMoveRowDown": (s) => s.inTable,
  "para.tableMoveColLeft": (s) => s.inTable,
  "para.tableMoveColRight": (s) => s.inTable,
  "para.tableDelRow": (s) => s.inTable,
  "para.tableDelCol": (s) => s.inTable,
  "para.tableDel": (s) => s.inTable,
  "para.tableCopy": (s) => s.inTable,
  "para.tableFormat": (s) => s.inTable,
  "para.tableAlignLeft": (s) => s.inTable,
  "para.tableAlignCenter": (s) => s.inTable,
  "para.tableAlignRight": (s) => s.inTable,

  "fmt.clear": (s) => s.hasSelection,




  "para.toc": (s) => s.hasHeadings,
};

export function useMenus(w: MenuWiring): MenuState {
  const {
    menus,
    menuHandlers,
    activeId,
    commandState,
    themes,
    documentTheme,
    menuRenderer,
    onNativePick,
    developerMode,
    recordingAssistant,
    recordingActive,
    recordingAvailable,
    webviewDefaultShortcuts,
  } = w;
  const {
    sidebarOpen,
    sidebarTab,
    dockOpen,
    toolbarMode,
    statusBarOpen,
    menuBarOpen,
    viewMode,
    focusMode,
    forceFocus,
    typewriter,
    readOnly,
    fullscreen,
    alwaysOnTop,
  } = w.view;


  const disabledCommands = useMemo(() => {
    const out = new Set<string>();


    const isOff = (item: MenuItemSpec): boolean => {
      if (item.submenu) {




        return item.submenu.every((child) => child === "sep" || isOff(child));
      }
      if (!menuHandlers[item.id]) return true;
      if (item.id === "view.devtools" && !developerMode) return true;
      if (
        item.id === "view.recordInput" &&
        (!developerMode || !recordingAssistant)
      ) {
        return true;
      }
      if (
        item.id === "view.exportRecording" &&
        (!developerMode || !recordingAssistant || !recordingAvailable)
      ) {
        return true;
      }
      if (item.needsDoc && activeId === null) return true;

      const seeCursor = cursorCondition[item.id];
      if (seeCursor && commandState) return !seeCursor(commandState);
      return false;
    };





    walkMenuItems(menus, (item) => {
      if (isOff(item)) out.add(item.id);
    });
    return out;
  }, [
    menus,
    menuHandlers,
    activeId,
    commandState,
    developerMode,
    recordingAssistant,
    recordingAvailable,
  ]);











  const menuChecks = useMemo<Record<string, boolean>>(
    () => ({
      "view.toggleSidebar": sidebarOpen,
      "view.outline": sidebarOpen && sidebarTab === "outline",
      "view.fileTree": sidebarOpen && sidebarTab === "tree",


      "view.toggleDock": dockOpen,



      "view.toolbarAlways": toolbarMode === "always",
      "view.toolbarHover": toolbarMode === "hover",
      "view.toolbarNever": toolbarMode === "never",
      "view.statusBar": statusBarOpen,
      "view.menuBar": menuBarOpen,
      "view.modeWysiwyg": viewMode === "wysiwyg",
      "view.modeSource": viewMode === "source",
      "view.focusMode": focusMode,
      "view.forceFocus": forceFocus,
      "view.typewriter": typewriter,
      "view.readOnly": readOnly,
      "view.fullscreen": fullscreen,
      "view.alwaysOnTop": alwaysOnTop,
      "view.recordInput": recordingActive,
    }),
    [
      sidebarOpen,
      sidebarTab,
      dockOpen,
      toolbarMode,
      statusBarOpen,
      menuBarOpen,
      viewMode,
      focusMode,
      forceFocus,
      typewriter,
      readOnly,
      fullscreen,
      alwaysOnTop,
      recordingActive,
    ],
  );




















  const accelIndex = useMemo(() => buildAccelIndex(menus), [menus]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {


      if (e.isComposing || e.keyCode === 229) return;
      if (
        developerMode &&
        webviewDefaultShortcuts &&
        isDeveloperToolsShortcut(e)
      ) {
        e.preventDefault();
        e.stopPropagation();
        menuHandlers["view.devtools"]?.();
        return;
      }
      if (shouldBlockBrowserShortcut(e, developerMode && webviewDefaultShortcuts)) {
        e.preventDefault();
        e.stopPropagation();
        return;
      }


      //




      //






      //



      //


      if (e.defaultPrevented) return;

      const id = accelIndex.get(accelSig(eventAccel(e)));
      if (!id) return;


      //





      if (cutPasteBoardKey.has(id)) return;



      if (isOutsideEditor(e.target)) return;





      if (disabledCommands.has(id)) return;

      const handler = menuHandlers[id];


      if (!handler) return;



      //





      e.preventDefault();
      handler();
    };

    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [
    accelIndex,
    menuHandlers,
    disabledCommands,
    developerMode,
    webviewDefaultShortcuts,
  ]);

















  useEffect(() => {
    let alreadyUninstall = false;
    let unsubscribe: UnlistenFn | null = null;

    on<string>(events.formatKey, (name2) => {
      if (name2 === "devtools") {
        if (developerMode && webviewDefaultShortcuts) {
          menuHandlers["view.devtools"]?.();
        }
        return;
      }
      const id = hostFormatKey[name2];
      if (!id) return;




      if (isOutsideEditor(document.activeElement)) return;
      if (disabledCommands.has(id)) return;
      menuHandlers[id]?.();
    }).then((f) => {


      if (alreadyUninstall) f();
      else unsubscribe = f;
    });

    return () => {
      alreadyUninstall = true;
      unsubscribe?.();
    };


  }, [
    menuHandlers,
    disabledCommands,
    developerMode,
    webviewDefaultShortcuts,
  ]);









  const [usingNativeMenu, setUsingNativeMenu] = useState(false);

  const language2 = useLanguage();
  const nativeMenuActive = menuRenderer === "system" && menuBarOpen;
  const nativeMenuTree = useMemo(
    () =>
      nativeMenuActive
        ? buildNativeTree(menus, disabledCommands, menuChecks, themes, documentTheme)
        : [],
    [nativeMenuActive, menus, disabledCommands, menuChecks, themes, documentTheme, language2],
  );
  const nativeMenuSignature = useMemo(
    () => nativeMenuPayloadKey(nativeMenuTree),
    [nativeMenuTree],
  );
  const appliedNativeMenu = useRef({ signature: "", active: false });

  useEffect(() => {
    let alive = true;
    let timer = 0;
    let serial = 0;

    if (!nativeMenuActive) {
      if (!appliedNativeMenu.current.active) {
        setUsingNativeMenu(false);
        return () => {
          alive = false;
        };
      }
      const request = ++serial;
      void api.nativeMenu
        .apply([])
        .then(() => {
          if (!alive || request !== serial) return;
          appliedNativeMenu.current = { signature: "", active: false };
          setUsingNativeMenu(false);
        })
        .catch((error) => {
          console.warn("[nota] Could not clear the native menu", error);
          if (!alive || request !== serial) return;
          appliedNativeMenu.current = { signature: "", active: false };
          setUsingNativeMenu(false);
        });
      return () => {
        alive = false;
        serial += 1;
      };
    }

    if (
      appliedNativeMenu.current.active &&
      appliedNativeMenu.current.signature === nativeMenuSignature
    ) {
      setUsingNativeMenu(true);
      return () => {
        alive = false;
      };
    }

    const request = ++serial;
    timer = window.setTimeout(() => {
      void api.nativeMenu
        .apply(nativeMenuTree)
        .then((ok) => {
          if (!alive || request !== serial) return;
          appliedNativeMenu.current = {
            signature: ok ? nativeMenuSignature : "",
            active: ok,
          };
          setUsingNativeMenu(ok);
        })
        .catch((error) => {
          console.error(
            "[nota] Native menu unavailable; using the HTML menu bar",
            error,
          );
          if (!alive || request !== serial) return;
          appliedNativeMenu.current = { signature: "", active: false };
          setUsingNativeMenu(false);
        });
    }, 60);

    return () => {
      alive = false;
      serial += 1;
      window.clearTimeout(timer);
    };
  }, [nativeMenuActive, nativeMenuSignature, nativeMenuTree]);



  useEffect(() => {
    let unlisten: (() => void) | null = null;
    let alive = true;

    void on<string>(events.nativeMenu, (id) => onNativePick(id)).then((u) => {
      if (alive) unlisten = u;
      else u();
    });

    return () => {
      alive = false;
      unlisten?.();
    };
  }, [onNativePick]);

  return { disabledCommands, menuChecks, usingNativeMenu };
}
