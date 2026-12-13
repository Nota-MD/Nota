import { useState } from "react";

import type { SettingsExportReport } from "@/bridge/types-settings-export";
import { useT } from "@/i18n";
import { open } from "@/ui/file-picker";
import {
  ActionButton,
  SettingRow,
  SettingsGroup,
  TextArea,
  Value,
} from "../primitives";
import { SettingsExportDialog } from "../SettingsExportDialog";
import { SettingsImportDialog } from "../SettingsImportDialog";
import { DebugPane } from "./DebugPane";
import { paneWriter, type PaneProps } from "./props";

export function AdvancedPane({
  debugMode,
  ...props
}: PaneProps & { debugMode: boolean }) {
  const {
    settings,
    settingsPresentation,
    onChange,
    onOpenConfigDir,
    onResetSettings,
  } = props;
  const t = useT();
  const writeDownload = paneWriter(settings, onChange, "download");

  const [exportPackageOpen, setExportPackageOpen] = useState(false);
  const [importPackagePath, setImportPackagePath] = useState<string | null>(null);
  const [exportResult, setExportResult] = useState<SettingsExportReport | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const [importResult, setImportResult] = useState<{
    path: string;
    restartRequired: boolean;
  } | null>(null);
  const [importError, setImportError] = useState<string | null>(null);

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

  return (
    <>
      <SettingsGroup title={t("Settings file")}>
        <SettingRow
          label={t("Location")}
          description={t("Open the folder holding the settings file")}
        >
          <ActionButton onClick={onOpenConfigDir}>{t("Open Folder…")}</ActionButton>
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
              onChange={(replacements) => writeDownload({ replacements })}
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

      {debugMode && <DebugPane {...props} />}

      <SettingsGroup title={t("Reset")}>
        <SettingRow
          label={t("Reset to Defaults")}
          description={t("Restore program settings to their factory values.")}
        >
          <ActionButton danger onClick={onResetSettings}>
            {t("Reset")}
          </ActionButton>
        </SettingRow>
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
    </>
  );
}
