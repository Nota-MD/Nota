
































import { useEffect, useState } from "react";

import { api, type AppLang, type NotificationPosition } from "@/bridge/ipc";
import type { SettingsExportReport } from "@/bridge/types-settings-export";
import { applyLanguage, useT } from "@/i18n";
import {
  ActionButton,
  SettingRow,
  SettingsGroup,
  Select,
  TextArea,
  Toggle,
  Value,
} from "../primitives";
import { SettingsExportDialog } from "../SettingsExportDialog";
import { SettingsImportDialog } from "../SettingsImportDialog";
import { SoftwareUpdatePane } from "@/ui/SoftwareUpdatePane";
import { open } from "@/ui/file-picker";
import { paneWriter, type PaneProps } from "./props";

export function GeneralPane({
  settings,
  settingsPresentation,
  onChange,
  onResetSettings,
}: PaneProps) {


  const t = useT();
  const write = paneWriter(settings, onChange, "general");
  const writeBelowLoad = paneWriter(settings, onChange, "download");
  const writeUpdate = paneWriter(settings, onChange, "updates");



  const [languageTable, setLanguageTable] = useState<AppLang | null>(null);
  const [languageBusy, setLanguageBusy] = useState(false);
  const [languageNotice, setLanguageNotice] = useState<string | null>(null);
  const [languageError, setLanguageError] = useState<string | null>(null);
  const [exportPackageOpen, setExportPackageOpen] = useState(false);
  const [importPackagePath, setImportPackagePath] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<SettingsExportReport | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<{
    path: string;
    restartRequired: boolean;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);
  useEffect(() => {
    let shouldUpdate = true;
    void api
      .appLang()
      .then((r) => {
        if (shouldUpdate) {
          applyLanguage(r.effective, r.entries);
          setLanguageTable(r);
        }
      })
      .catch(() => {

      });
    return () => {
      shouldUpdate = false;
    };
  }, []);

  const POSITIONS: Array<{ value: NotificationPosition; label: string }> = [
    { value: "bottom-right", label: t("Bottom right") },
    { value: "top-center", label: t("Top center") },
  ];

  const chooseImportPackage = async () => {
    const path = await open({
      title: t("Choose settings package"),
      multiple: false,
      filters: [
        { name: t("Nota settings package"), extensions: ["nota-backup", "zip"] },
      ],
    }).catch(() => null);
    if (path) setImportPackagePath(path);
  };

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
        t(
          "Imported “{0}”. Select it above to use it now.",
          imported.label,
        ),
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

      <SettingsGroup title={t("Downloads")}>
        <SettingRow
          label={t("Download replacement rules")}
          layout="columns"
          description={t(
            "One rule per line: prefix => replacement. Use /pattern/flags => replacement for regex; g replaces all. Resulting URLs must use HTTPS.",
          )}
        >
          <div className="stg-download-rules">
            <TextArea
              value={settings.download.replacements}
              rows={5}
              mono
              spellCheck={false}
              placeholder={
                "https://api.github.com/ => https://gh-proxy.com/https://api.github.com/\nhttps://github.com/ => https://gh-proxy.com/https://github.com/"
              }
              onChange={(replacements) => writeBelowLoad({ replacements })}
            />
          </div>
        </SettingRow>
      </SettingsGroup>

      <SettingsGroup title={t("Settings package")}>
        <SettingRow
          label={t("Export settings and data")}
          description={t(
            "Choose program settings, user data, and each extension's settings, data, or installation package independently. The result is a ZIP-based settings package, not an application installer.",
          )}
        >
          <ActionButton onClick={() => setExportPackageOpen(true)}>
            {t("Export settings package…")}
          </ActionButton>
        </SettingRow>
        <SettingRow
          label={t("Import settings and data")}
          description={t(
            "Inspect a Nota settings package before restoring safely selected settings, data, themes, and extension files.",
          )}
        >
          <ActionButton onClick={() => void chooseImportPackage()}>
            {t("Import settings package…")}
          </ActionButton>
        </SettingRow>
        {exportResult && (
          <SettingRow label={t("Last export")}>
            <Value>{exportResult.path}</Value>
          </SettingRow>
        )}
        {importResult && (
          <SettingRow label={t("Last import")}>
            <Value>
              {importResult.path}
              {importResult.restartRequired ? ` / ${t("Restart required")}` : ""}
            </Value>
          </SettingRow>
        )}
        {exportError && (
          <SettingRow label={t("Export failed")}>
            <Value>{exportError}</Value>
          </SettingRow>
        )}
        {importError && (
          <SettingRow label={t("Import failed")}>
            <Value>{importError}</Value>
          </SettingRow>
        )}
      </SettingsGroup>

      {exportPackageOpen && (
        <SettingsExportDialog
          presentation={settingsPresentation}
          onClose={() => setExportPackageOpen(false)}
          onExported={(report) => {
            setExportResult(report);
            setExportError(null);
            setExportPackageOpen(false);
          }}
          onError={(message) => setExportError(message)}
        />
      )}

      {importPackagePath && (
        <SettingsImportDialog
          initialPackagePath={importPackagePath}
          presentation={settingsPresentation}
          onClose={() => setImportPackagePath(null)}
          onImported={(report) => {
            setImportResult({
              path: report.package,
              restartRequired: report.restart_required,
            });
            setImportError(null);
            setImportPackagePath(null);
            if (report.settings) onChange(report.settings);
          }}
          onError={(message) => setImportError(message)}
        />
      )}

      <SettingsGroup title={t("Reset")}>
        <SettingRow
          label={t("Reset to Defaults")}
          description={t("Restore program settings to their factory values.")}
        >
          <ActionButton onClick={onResetSettings}>{t("Reset")}</ActionButton>
        </SettingRow>
      </SettingsGroup>
    </>
  );
}
