import { getVersion } from "@tauri-apps/api/app";
import type { UnlistenFn } from "@tauri-apps/api/event";
import { Image as ClipboardImage } from "@tauri-apps/api/image";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  readImage,
  readText,
  writeHtml,
  writeImage,
} from "@tauri-apps/plugin-clipboard-manager";
import { openUrl, revealItemInDir } from "@tauri-apps/plugin-opener";

export {
  ClipboardImage,
  getCurrentWebview,
  getCurrentWindow,
  getVersion,
  openUrl,
  readImage,
  readText,
  revealItemInDir,
  writeHtml,
  writeImage,
};

export type { UnlistenFn };
