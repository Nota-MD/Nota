








import { listen, type UnlistenFn } from "@tauri-apps/api/event";





export function on<T>(event: string, handler: (payload: T) => void): Promise<UnlistenFn> {
  return listen<T>(event, (e) => handler(e.payload));
}













export const events = {













  focusState: "nota:focus-state",











  focusBeep: "nota:focus-beep",

  updateProgress: "nota:update-progress",
  notify: "nota:notify",
  /** Successful settings write broadcast to every open WebView window. */
  settingsChanged: "nota:settings-changed",
  /** A file inside a user theme directory changed and inventories may be stale. */
  themesChanged: "nota:themes-changed",
  documentChanged: "nota:document-changed",

















  documentEdit: "nota:document-edit",














  pluginPanel: "nota:plugin-panel",
  /** Developer-mode Lua hot reload completed or was rejected transactionally. */
  pluginReloaded: "nota:plugin-reloaded",
  /** Live developer bridge theme replacement. */
  devBridgeTheme: "nota:dev-bridge-theme",
  /** Developer bridge request that must run in the WebView command host. */
  devBridgeCommand: "nota:dev-bridge-command",











  pluginReview: "nota:plugin-review",
  /**
   * An extension asked the host to reveal one of its registered panels in the
   * right-hand dock.
   *
   * The event carries an intent only. Visibility and the active tab belong to
   * the frontend; panel content is still pulled through the ordinary path.
   */
  pluginPanelFocus: "nota:plugin-panel-focus",



























  pluginStream: "nota:plugin-stream",







  nativeMenu: "nota:native-menu",
















  quitRequested: "nota:close-requested",
  updateInstallRequested: "nota:update-install-requested",
  updateInstallState: "nota:update-install-state",
  /** Native touchpad pinch forwarded by the desktop host. */
  pinchZoom: "nota:pinch-zoom",















  fileChanged: "nota:file-changed",








  openDocument: "nota:open-document",














  secondInstance: "nota:second-instance",





















  formatKey: "nota:format-key",





} as const;
