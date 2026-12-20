











































import type { Settings, UiMode, UiStyle } from "@/bridge/ipc";
import { distribution } from "@/distribution";
import { accentVars } from "./accent";
import {
  platformUiStyle,
  scopedDistributionAccent,
  uiPlatform,
} from "./distribution-theme";


function systemPrefersDark(): boolean {
  return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
}

export function resolveMode(mode: UiMode): "light" | "dark" {
  if (mode === "auto") return systemPrefersDark() ? "dark" : "light";
  return mode;
}

export function resolveStyle(style: UiStyle): string {
  return style === "auto" || style === "platform"
    ? platformUiStyle(uiPlatform(navigator.userAgent))
    : style;
}


export function applyTheme(settings: Settings): () => void {
  const root = document.documentElement;

  const paint = () => {
    const activeStyle = resolveStyle(settings.ui_style);
    root.dataset.uiStyle = activeStyle;
    root.dataset.uiMode = resolveMode(settings.ui_mode);
    const smoothCaret = settings.editor.smooth_caret ?? settings.appearance.smooth_caret ?? true;
    root.dataset.smoothCaret = smoothCaret ? "on" : "off";
    root.dataset.caretBlink = settings.editor.caret_blink_style ?? "step";




    const customEditorFont = settings.appearance.custom_font_size;



    root.dataset.editorFontSize = customEditorFont ? "custom" : "auto";
    if (customEditorFont) {
      root.style.setProperty("--editor-font-size", `${settings.ui_font_size}px`);
    } else {
      root.style.removeProperty("--editor-font-size");
    }





    //


    //





    const accent = scopedDistributionAccent(
      settings.appearance.accent,
      activeStyle,
      distribution.branding,
      uiPlatform(navigator.userAgent),
    );
    const accentProperties = accent ? accentVars(accent) : null;
    if (accentProperties) {
      // Imported UI themes load after the built-in sheet. Keep the user's accent
      // above their root declarations, including themes that mark tokens important.
      for (const [property, value] of Object.entries(accentProperties)) {
        root.style.setProperty(property, value, "important");
      }
    } else {



      root.style.removeProperty("--accent");
      root.style.removeProperty("--accent-fg");
      root.style.removeProperty("--switch-on");
    }




    //


    //


    if (settings.editor.paragraph_indent) {
      const width = Math.min(8, Math.max(1, Math.round(settings.editor.paragraph_indent_chars)));
      root.style.setProperty("--para-indent", `${width}em`);
    } else {
      root.style.removeProperty("--para-indent");
    }



    //



    //



    //







    const originalWidth = settings.appearance.sidebar_width;
    const sideBarWidth = Number.isFinite(originalWidth)
      ? Math.min(480, Math.max(180, Math.round(originalWidth)))
      : 240;
    root.style.setProperty("--sidebar-width", `${sideBarWidth}px`);



    const originalRight = settings.appearance.dock_width;
    const rightBarWidth = Number.isFinite(originalRight)
      ? Math.min(560, Math.max(200, Math.round(originalRight)))
      : 260;
    root.style.setProperty("--dock-width", `${rightBarWidth}px`);
  };

  paint();


  const mq = window.matchMedia?.("(prefers-color-scheme: dark)");
  if (settings.ui_mode === "auto" && mq) {
    mq.addEventListener("change", paint);
    return () => mq.removeEventListener("change", paint);
  }

  return () => {};
}
