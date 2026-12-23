

























import type { PluginInfo, PluginPanel } from "@/bridge/ipc";
import { t } from "@/i18n";






export function keyNameDescription(s: PluginInfo["signature"]): string {
  switch (s) {
    case "verified":
      return t("verified");
    case "unknown":
      return t("unknown signer");
    case "unsigned":
      return t("unsigned");
    default:


      return t("origin not recorded");
  }
}







export function pluginOriginDescription(p: PluginInfo): string {
  const comePath = p.origin === "user" ? t("user") : t("builtin");
  return `${comePath} / ${keyNameDescription(p.signature)}`;
}









export function languageMismatch(p: PluginInfo): boolean {
  return p.langs.length > 0 && !p.lang_ok;
}


export function languageHint(): string {
  return t("This extension does not support your language");
}









export function languageTag(tag: string): string | undefined {
  const table2: Record<string, string> = {
    en: t("English"),
    "zh-CN": t("Chinese (Simplified)"),
  };
  return table2[tag];
}









export function ableForceName(tag: string): string | undefined {
  const table2: Record<string, string> = {
    "document.read": t("Read the document"),
    "document.write": t("Edit the document"),
    "fs.read": t("Read workspace files"),
    "fs.write": t("Write workspace files"),
    "process.git": t("Run git"),
    "process.devserver": t("Start a dev server"),
    "system.exec": t("Run whitelisted tools"),
    "network.http": t("Make network requests"),
    "ai.context.read": t("Read its own AI context"),
    "ai.context.write": t("Write its own AI context"),
    "ui.notify": t("Show notifications"),
    "ui.open_url": t("Open the browser"),
    "ui.panel": t("Add sidebar panels"),
    "ui.menu": t("Add menu entries"),
    "editor.input": t("Provide an editor input adapter"),
    "settings.own": t("Read and write its own settings"),



    "data.own": t("Read/write its own data"),
    state: t("Keep private JSON state"),
    "mcp.client": t("Connect to local MCP servers"),
  };
  return table2[tag];
}

export function capabilityDescription(tag: string): string | undefined {
  const table2: Record<string, string> = {
    "document.read": t("Read the current document, its path and selection."),
    "document.write": t("Edit the current document through undoable editor changes."),
    "fs.read": t("Read files inside the current workspace."),
    "fs.write": t("Write files inside the current workspace."),
    "process.git": t("Run git commands in the current workspace."),
    "process.devserver": t(
      "Start the local development server declared in the extension manifest.",
    ),
    "system.exec": t(
      "Run git, pandoc, or slidev inside the workspace sandbox with a timeout.",
    ),
    "network.http": t(
      "Make HTTPS requests. Plain HTTP requires a separate extension declaration.",
    ),
    "ai.context.read": t("Read the extension's own AI context."),
    "ai.context.write": t("Write the extension's own AI context."),
    "ui.notify": t("Show notifications."),
    "ui.open_url": t("Open HTTPS addresses in the system browser."),
    "ui.panel": t("Show a panel in the sidebar."),
    "ui.menu": t("Add entries to menus."),
    "editor.input": t("Provide an editor input adapter, such as Vim."),
    "settings.own": t("Read and write the extension's own settings."),
    "data.own": t("Read and write the extension's own data folder."),
    state: t(
      "Read and write persistent JSON state owned by this extension.",
    ),
    "mcp.client": t(
      "Call tools exposed by MCP servers on localhost, 127.0.0.1, or ::1.",
    ),
  };
  return table2[tag];
}







export function positionName(location: PluginPanel["location"]): string | undefined {
  const table2: Record<string, string> = {
    right: t("right dock"),
    main: t("editing area"),
  };
  return table2[location];
}
