import { useEffect, useState } from "react";

import { api, type AppLang, type NotificationPosition } from "@/bridge/ipc";
import { applyLanguage, useT } from "@/i18n";
import { SoftwareUpdatePane } from "@/ui/SoftwareUpdatePane";
import { open } from "@/ui/file-picker";
import {
  ActionButton,
  SettingRow,
  SettingsGroup,
  Select,
  Toggle,
  Value,
} from "../primitives";
import { paneWriter, type PaneProps } from "./props";

export function GeneralPane({ settings, onChange }: PaneProps) {
  const t = useT();
  const write = paneWriter(settings, onChange, "general");
  const writeUpdate = paneWriter(settings, onChange, "updates");

  const [languageTable, setLanguageTable] = useState<AppLang | null>(null);
  const [languageBusy, setLanguageBusy] = useState(false);
  const [languageNotice, setLanguageNotice] = useState<string | null>(null);
  const [languageError, setLanguageError] = useState<string | null>(null);

  useEffect(() => {
    let shouldUpdate = true;
    void api
      .appLang()
      .then((result) => {
        if (!shouldUpdate) return;
        applyLanguage(result.effective, result.entries);
        setLanguageTable(result);
      })
      .catch(() => undefined);
    return () => {
      shouldUpdate = false;
    };
  }, []);

  const POSITIONS: Array<{ value: NotificationPosition; label: string }> = [
    { value: "bottom-right", label: t("Bottom right") },
    { value: "top-center", label: t("Top center") },
  ];

  const refreshLanguagePacks = async () => {
    setLanguageBusy(true);
    setLanguageError(null);
    try {
      const refreshed = await api.appLang();
      applyLanguage(refreshed.effective, refreshed.entries);
      setLanguageTable(refreshed);
    } catch (error) {
      setLanguageError(String(error));
    } finally {
      setLanguageBusy(false);
    }
  };

  const switchLanguage = async (next: string) => {
    setLanguageBusy(true);
    setLanguageError(null);
    try {
      await onChange({
        general: {
          ...settings.general,
          language: next,
        },
      });
      const resolved = await api.appLangFor(next);
      applyLanguage(resolved.effective, resolved.entries);
      setLanguageTable(resolved);
    } catch (error) {
      setLanguageError(String(error));
    } finally {
      setLanguageBusy(false);
    }
  };

  const importLanguagePack = async () => {
    const path = await open({
      title: t("Choose a Nota language pack"),
      multiple: false,
      filters: [
        {
          name: t("Nota language pack"),
          extensions: ["nota-language", "toml"],
        },
      ],
    }).catch((error) => {
      setLanguageError(String(error));
      return null;
    });
    if (!path) return;
    setLanguageBusy(true);
    setLanguageError(null);
    setLanguageNotice(null);
    try {
      const imported = await api.languagePacks.importPath(path);
      const refreshed = await api.appLang();
      applyLanguage(refreshed.effective, refreshed.entries);
      setLanguageTable(refreshed);
      setLanguageNotice(
        t("Imported “{0}”. Select it above to use it now.", imported.label),
      );
    } catch (error) {
      setLanguageError(String(error));
    } finally {
      setLanguageBusy(false);
    }
  };

  const openLanguagePacksFolder = async () => {
    setLanguageError(null);
    try {
      await api.languagePacks.openDir();
    } catch (error) {
      setLanguageError(String(error));
    }
  };

  const selectedLanguageIsMissing =
    settings.general.language !== "auto" &&
    languageTable !== null &&
    !languageTable.available.some(
      (language) => language.tag === settings.general.language,
    );

  return (
    <>
      <SettingsGroup title={t("Interface language")}>
        <SettingRow label={t("Language")}>
          <Select
            value={settings.general.language}
            disabled={languageBusy}
            onChange={(language) => void switchLanguage(language)}
            options={[
              { value: "auto", label: t("Automatic (follow the system)") },
              ...(languageTable?.available ?? []).map((language) => ({
                value: language.tag,
                label: t(language.label),
              })),
              ...(selectedLanguageIsMissing
                ? [
                    {
                      value: settings.general.language,
                      label: t(
                        "{0} (language pack not found — using English)",
                        settings.general.language,
                      ),
                    },
                  ]
                : []),
            ]}
          />
        </SettingRow>
        <SettingRow label={t("Language pack sources")}>
          <div className="stg-inline stg-theme-actions">
            <ActionButton disabled={languageBusy} onClick={() => void importLanguagePack()}>
              {t("Import…")}
            </ActionButton>
            <ActionButton disabled={languageBusy} onClick={() => void refreshLanguagePacks()}>
              {t("Refresh")}
            </ActionButton>
            <ActionButton onClick={() => void openLanguagePacksFolder()}>
              {t("Open language pack folder…")}
            </ActionButton>
          </div>
        </SettingRow>
        {languageNotice && (
          <SettingRow label={t("Language pack")}>
            <Value>{languageNotice}</Value>
          </SettingRow>
        )}
        {languageError && (
          <SettingRow label={t("Language pack error")}>
            <Value>{languageError}</Value>
          </SettingRow>
        )}
        {(languageTable?.problems ?? []).map((problem, index) => (
          <SettingRow
            key={`${index}:${problem}`}
            label={index === 0 ? t("Language pack problems") : ""}
          >
            <Value>{problem}</Value>
          </SettingRow>
        ))}
      </SettingsGroup>

      <SettingsGroup title={t("Extensions")}>
        <SettingRow
          label={t("Enable extensions")}
          description={t(
            "When off, every extension stops running and its menus, panels and settings pages are hidden. Installed extensions and their individual enabled states are kept.",
          )}
        >
          <Toggle
            checked={settings.general.extensions_enabled}
            onChange={(extensions_enabled) => write({ extensions_enabled })}
          />
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("Updates")}>
        <SettingRow
          label={t("Release channel")}
          description={t(
            "Stable follows regular releases. Prerelease follows the newest unstable prerelease build.",
          )}
        >
          <Select
            value={settings.updates.release_channel}
            options={[
              { value: "stable", label: t("Stable") },
              { value: "prerelease", label: t("Prerelease") },
            ]}
            onChange={(release_channel) => writeUpdate({ release_channel })}
          />
        </SettingRow>
        <SettingRow
          label={t("Check for updates at startup")}
          description={t(
            "Runs one update check in the background after Nota starts. Nota never downloads or installs an update without confirmation.",
          )}
        >
          <Toggle
            checked={settings.updates.check_on_startup}
            onChange={(check_on_startup) => writeUpdate({ check_on_startup })}
          />
        </SettingRow>
        <SettingRow
          label={t("Notify me when an update is available")}
          description={t(
            "Shows a persistent notification when the startup check finds a newer version. This option is available only when startup checks are enabled.",
          )}
        >
          <Toggle
            checked={settings.updates.notify_when_available}
            disabled={!settings.updates.check_on_startup}
            onChange={(notify_when_available) => writeUpdate({ notify_when_available })}
          />
        </SettingRow>
        <SettingRow
          label={t("Notification position")}
          description={t("Applies to all in-app notifications.")}
        >
          <Select
            value={settings.updates.notification_position}
            options={POSITIONS}
            onChange={(notification_position) => writeUpdate({ notification_position })}
          />
        </SettingRow>
        <SettingRow
          label={t("Check for updates now")}
          description={t(
            "Checks the fixed official release manifest and shows the package selected for this installation.",
          )}
        >
          <div className="stg-update-panel">
            <SoftwareUpdatePane autoCheck={false} />
          </div>
        </SettingRow>
      </SettingsGroup>
    </>
  );
}
