







import { useEffect, useState } from "react";

import { api } from "@/bridge/ipc";
import type { DevBridgeStatus } from "@/bridge/types";
import { useLanguage, useT } from "@/i18n";
import {
  DeveloperBridgeDialog,
  DeveloperBridgeStatusRow,
} from "@/ui/DeveloperBridgeDialog";
import { ActionButton, SettingRow, SettingsGroup, Toggle } from "../primitives";
import type { PaneProps } from "./props";

export function DebugPane({
  settings,
  onChange,
  onImportLanguagePack,
  onExportLanguagePack,
}: PaneProps) {
  const t = useT();
  const activeBaseLanguage = useLanguage();
  const [bridgeStatus, setBridgeStatus] = useState<DevBridgeStatus | null>(null);
  const [bridgeOpen, setBridgeOpen] = useState(false);

  const refreshBridge = () => {
    void api.devBridge.status().then(setBridgeStatus).catch(() => setBridgeStatus(null));
  };

  useEffect(() => {
    refreshBridge();
    const timer = window.setInterval(refreshBridge, 2000);
    return () => window.clearInterval(timer);
  }, []);

  const disableDeveloperMode = () => {
    onChange({
      general: {
        ...settings.general,
        debug_mode: false,
        recording_assistant: false,
        lua_hot_reload: false,
        language_dev_mode: false,
        dev_bridge_enabled: false,
        webview_default_shortcuts: false,
      },
    });
    void api.devBridge.disable().then(setBridgeStatus);
  };

  return (
    <>
      <SettingsGroup title={t("Developer Mode")}>
        <SettingRow
          label={t("Developer mode is enabled")}
          description={t(
            "Developer mode reveals diagnostics and advanced tools. Internal log output remains disabled unless explicitly requested.",
          )}
        >
          <ActionButton onClick={disableDeveloperMode}>{t("Turn Off")}</ActionButton>
        </SettingRow>
        <SettingRow
          label={t("Debug log")}
          description={t(
            "Opens a live terminal-style backend log in a separate window. The log window is intentionally unstyled and untranslated.",
          )}
        >
          <ActionButton onClick={() => void api.window.openDebugLog()}>
            {t("Open Log")}
          </ActionButton>
        </SettingRow>
        <SettingRow
          label={t("Element hover inspector")}
          description={t(
            "Show the computed font, colors, box size and padding below the interface element under the pointer.",
          )}
        >
          <Toggle
            checked={settings.general.element_inspector}
            onChange={(element_inspector) =>
              onChange({
                general: { ...settings.general, element_inspector },
              })
            }
          />
        </SettingRow>
        <SettingsGroup
          title={t("Recording assistant")}
          help={t(
            "Records trusted editor text, keys and shortcuts as a JSON input script. While enabled, use the View menu or the recording shortcut to start and stop recording; stopping opens a save dialog.",
          )}
        >
          <SettingRow
            label={t("Enable recording assistant")}
            description={t(
              "Adds Start/Stop Input Recording and Export Input Recording commands. Recordings can be replayed with DevKit.",
            )}
          >
            <Toggle
              checked={settings.general.recording_assistant}
              onChange={(recording_assistant) =>
                onChange({
                  general: { ...settings.general, recording_assistant },
                })
              }
            />
          </SettingRow>
        </SettingsGroup>
        <SettingRow
          label={t("Lua extension auto-reload")}
          description={t(
            "Watch installed extension folders and reload after Lua or plugin.toml changes. Failed reloads keep the previous working extension.",
          )}
        >
          <Toggle
            checked={settings.general.lua_hot_reload}
            onChange={(lua_hot_reload) =>
              onChange({
                general: { ...settings.general, lua_hot_reload },
              })
            }
          />
        </SettingRow>
        <SettingRow
          label={t("Selectable interface text")}
          description={t(
            "Allow dragging to select labels and other interface text. Document content and input fields remain selectable either way.",
          )}
        >
          <Toggle
            checked={settings.general.select_ui_text ?? false}
            onChange={(select_ui_text) =>
              onChange({
                general: { ...settings.general, select_ui_text },
              })
            }
          />
        </SettingRow>
        <SettingsGroup
          title={t("Language pack development")}
          help={t(
            "When Nota uses the native system menu, menu labels are drawn by the operating system outside the WebView and cannot be translated with the in-place language editor. Switch the menu style to Nota to edit menu text.",
          )}
        >
          <SettingRow
            label={t("Language pack development mode")}
            description={t(
              "Creates a writable dev language pack from the current interface language. If dev already exists, its contents are loaded unchanged. Hold interface text for 0.7 seconds to edit it.",
            )}
          >
            <Toggle
              checked={settings.general.language_dev_mode}
              onChange={(language_dev_mode) =>
                onChange({
                  general: {
                    ...settings.general,
                    language_dev_mode,
                    language: language_dev_mode
                      ? "dev"
                      : settings.general.language === "dev"
                        ? activeBaseLanguage
                        : settings.general.language,
                  },
                })
              }
            />
          </SettingRow>
          <SettingRow label={t("Language pack file")}>
            <div className="stg-inline">
              <ActionButton
                disabled={!settings.general.language_dev_mode}
                onClick={onImportLanguagePack}
              >
                {t("Import…")}
              </ActionButton>
              <ActionButton
                disabled={!settings.general.language_dev_mode}
                onClick={onExportLanguagePack}
              >
                {t("Export…")}
              </ActionButton>
            </div>
          </SettingRow>
        </SettingsGroup>
        <SettingRow
          label={t("Enable WebView default shortcuts")}
          description={t(
            "Allows WebView-native reload, find-next, download, view-source and developer-tools shortcuts. Effective only while developer mode is enabled.",
          )}
        >
          <Toggle
            checked={settings.general.webview_default_shortcuts}
            onChange={(webview_default_shortcuts) =>
              onChange({
                general: { ...settings.general, webview_default_shortcuts },
              })
            }
          />
        </SettingRow>
        <SettingRow
          label={t("Developer bridge")}
          description={t(
            "Expose the authenticated Host Control API to Nota DevKit. Access is protected by a password, a five-step confirmation and an IP whitelist.",
          )}
        >
          <DeveloperBridgeStatusRow
            status={bridgeStatus}
            onEnable={() => setBridgeOpen(true)}
            onDisable={() => {
              void api.devBridge.disable().then(setBridgeStatus);
              onChange({
                general: { ...settings.general, dev_bridge_enabled: false },
              });
            }}
            onRevoke={() => {
              void api.devBridge.revoke().then(setBridgeStatus);
            }}
          />
        </SettingRow>
      </SettingsGroup>
      {bridgeOpen ? (
        <DeveloperBridgeDialog
          general={settings.general}
          passwordSet={bridgeStatus?.password_set ?? false}
          onChange={(general) => {
            onChange({ general });
            refreshBridge();
          }}
          onClose={() => setBridgeOpen(false)}
        />
      ) : null}
    </>
  );
}
