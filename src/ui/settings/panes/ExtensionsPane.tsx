import { useState } from "react";

import type { PluginInfo, PluginUpdateInfo, trustRecord } from "@/bridge/ipc";
import { useT } from "@/i18n";
import type { pluginAction } from "@/ui/usePlugins";
import {
  ableForceName,
  capabilityDescription,
  languageHint,
  languageMismatch,
  languageTag,
  pluginOriginDescription,
} from "@/ui/pluginText";
import { pluginApiHintKey } from "@/ui/plugin-api";
import {
  ActionButton,
  Note,
  SettingRow,
  SettingsGroup,
  Toggle,
  Value,
} from "../primitives";
import { PluginSettingsPane } from "./PluginSettingsPane";

export interface ExtensionsPaneProps {
  plugins: PluginInfo[];
  messageTask: trustRecord[];
  updates: PluginUpdateInfo[];
  action: pluginAction;
}

type ExtensionsTab = "installed" | "updates" | "trust";

function ExtensionMark({ name }: { name: string }) {
  const letter = Array.from(name.trim())[0]?.toUpperCase() ?? "?";
  return (
    <span className="extension-card-mark" aria-hidden="true">
      {letter}
    </span>
  );
}

export function ExtensionsPane({
  plugins,
  messageTask,
  updates,
  action,
}: ExtensionsPaneProps) {
  const t = useT();
  const [tab, setTab] = useState<ExtensionsTab>("installed");
  const [settingsPluginId, setSettingsPluginId] = useState<string | null>(null);
  const [permissionPluginId, setPermissionPluginId] = useState<string | null>(null);
  const busy = action.busy;
  const disabled = busy !== null;
  const updateTable = new Map(updates.map((update) => [update.id, update]));
  const updatable = updates.filter((update) => update.available);
  const settingsPlugin = settingsPluginId
    ? plugins.find((plugin) => plugin.id === settingsPluginId) ?? null
    : null;

  const selectTab = (next: ExtensionsTab) => {
    setTab(next);
    setSettingsPluginId(null);
  };

  return (
    <div className="extension-manager">
      <div
        className="extension-manager-tabs"
        role="tablist"
        aria-label={t("Extensions")}
      >
        {(
          [
            ["installed", t("Extensions")],
            ["updates", t("Updates")],
            ["trust", t("Trust management")],
          ] as const
        ).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            className="extension-manager-tab"
            aria-selected={tab === id}
            onClick={() => selectTab(id)}
          >
            <span>{label}</span>
            {id === "updates" && updatable.length > 0 && (
              <span className="extension-manager-count">{updatable.length}</span>
            )}
          </button>
        ))}
      </div>

      {tab === "installed" && settingsPlugin && (
        <section className="extension-settings-view">
          <div className="extension-settings-head">
            <button
              type="button"
              className="btn stg-action"
              onClick={() => setSettingsPluginId(null)}
            >
              ‹ {t("Back")}
            </button>
            <ExtensionMark name={settingsPlugin.name} />
            <div>
              <strong>{settingsPlugin.name}</strong>
              <span className="extension-card-version">{settingsPlugin.version}</span>
            </div>
          </div>
          <PluginSettingsPane plugins={[settingsPlugin]} action={action} />
        </section>
      )}

      {tab === "installed" && !settingsPlugin && (
        <>
          <div className="extension-manager-toolbar">
            <ActionButton disabled={disabled} onClick={() => void action.install()}>
              {busy === "install" ? t("Installing…") : t("Install from file…")}
            </ActionButton>
            <ActionButton disabled={disabled} onClick={() => void action.openDirectory2()}>
              {t("Extension folder")}
            </ActionButton>
          </div>

          {plugins.length === 0 ? (
            <Note>
              {t(
                "No extensions are installed. Use “Install from file…” to install one. An extension package includes plugin.toml and its entry file, and is available immediately after installation.",
              )}
            </Note>
          ) : (
            <div className="extension-grid">
              {plugins.map((plugin) => {
                const update = updateTable.get(plugin.id);
                return (
                  <article
                    key={plugin.id}
                    className="extension-card"
                    data-disabled={plugin.state === "disabled" || undefined}
                  >
                    <div className="extension-card-main">
                      <ExtensionMark name={plugin.name} />
                      <div className="extension-card-copy">
                        <div className="extension-card-title">
                          <strong>{plugin.name}</strong>
                          <span className="extension-card-version">{plugin.version}</span>
                        </div>
                        <p className="plugin-desc">
                          {plugin.description || t("No description provided.")}
                        </p>
                      </div>
                    </div>

                    <ExtensionDetails
                      plugin={plugin}
                      update={update}
                      permissionsOpen={permissionPluginId === plugin.id}
                      onTogglePermissions={() =>
                        setPermissionPluginId((current) =>
                          current === plugin.id ? null : plugin.id,
                        )
                      }
                    />

                    <div className="extension-card-footer">
                      <div className="extension-card-actions">
                        <ActionButton
                          disabled={disabled || plugin.settings.length === 0}
                          title={
                            plugin.settings.length === 0
                              ? t("This extension has no settings.")
                              : t("Extension settings")
                          }
                          onClick={() => setSettingsPluginId(plugin.id)}
                        >
                          {t("Extension settings")}
                        </ActionButton>
                        {update?.available && (
                          <ActionButton
                            disabled={disabled}
                            onClick={() => void action.update(plugin.id)}
                          >
                            {busy === plugin.id
                              ? t("Updating…")
                              : t("Update to {0}", update.latestVersion ?? "")}
                          </ActionButton>
                        )}
                        {plugin.signature === "unknown" && (
                          <ActionButton
                            disabled={disabled}
                            title={t("Trust {0}", plugin.key_id ?? t("this signer"))}
                            onClick={() => void action.messageTask(plugin.id, plugin.key_id)}
                          >
                            {t("Trust")}
                          </ActionButton>
                        )}
                        <ActionButton
                          disabled={disabled}
                          title={t(
                            "Save as a .nota-plugin package — to hand to someone else to install, or as a backup.",
                          )}
                          onClick={() => void action.export(plugin.id)}
                        >
                          {t("Export…")}
                        </ActionButton>
                        {plugin.removable && (
                          <ActionButton
                            danger
                            disabled={disabled}
                            title={t("Delete this extension from disk. Its settings file is kept.")}
                            onClick={() => void action.unload(plugin.id)}
                          >
                            {t("Remove")}
                          </ActionButton>
                        )}
                      </div>
                      <Toggle
                        checked={plugin.state !== "disabled"}
                        disabled={disabled}
                        aria-label={
                          plugin.state === "disabled"
                            ? `${t("Enable")}: ${plugin.name}`
                            : `${t("Disable")}: ${plugin.name}`
                        }
                        onChange={(enabled) => void action.toggle(plugin.id, enabled)}
                      />
                    </div>
                  </article>
                );
              })}
            </div>
          )}
        </>
      )}

      {tab === "updates" && (
        <>
          <SettingsGroup title={t("Extension updates")}>
            <SettingRow
              label={t("Extension updates")}
              description={t(
                "Installed extensions can declare a trusted latest.json repository. Updates use the same package validation and atomic replacement as file installation.",
              )}
            >
              <div className="stg-inline">
                <ActionButton disabled={disabled} onClick={() => void action.checkForUpdates()}>
                  {busy === "check for updates" ? t("Checking…") : t("Check for Updates")}
                </ActionButton>
                <ActionButton
                  disabled={disabled || updatable.length === 0}
                  onClick={() => void action.updateAll()}
                >
                  {busy === "update all"
                    ? t("Updating…")
                    : t("Update All ({0})", updatable.length)}
                </ActionButton>
              </div>
            </SettingRow>
          </SettingsGroup>

          {updates.length === 0 ? (
            <Note>{t("No extension update check has run yet.")}</Note>
          ) : (
            <div className="extension-update-list">
              {updates.map((update) => (
                <article key={update.id} className="extension-update-item">
                  <div>
                    <strong>{update.name}</strong>
                    <span className="extension-card-version">
                      {update.latestVersion && update.available
                        ? `${update.currentVersion} → ${update.latestVersion}`
                        : update.currentVersion}
                    </span>
                  </div>
                  {update.error ? (
                    <span className="plugin-error">
                      {t("Update check failed: {0}", update.error)}
                    </span>
                  ) : update.available ? (
                    <span className="plugin-desc">
                      {update.notes || t("Update to {0}", update.latestVersion ?? "")}
                    </span>
                  ) : (
                    <span className="plugin-desc">{t("Up to date")}</span>
                  )}
                  {update.available && (
                    <div className="extension-update-actions">
                      <ActionButton
                        disabled={disabled}
                        onClick={() => void action.update(update.id)}
                      >
                        {busy === update.id
                          ? t("Updating…")
                          : t("Update to {0}", update.latestVersion ?? "")}
                      </ActionButton>
                    </div>
                  )}
                </article>
              ))}
            </div>
          )}
        </>
      )}

      {tab === "trust" && (
        <>
          <SettingsGroup title={t("Trust management")}>
            <SettingRow
              label={t("Local trust store")}
              description={t(
                "Nota ships with no trusted signers. Keys trusted by you are stored only in this user profile.",
              )}
            >
              <Value>
                <code>trusted-keys.toml</code>
              </Value>
            </SettingRow>
          </SettingsGroup>

          {messageTask.length === 0 ? (
            <Note>
              {t(
                "No signers are trusted. Use Trust on a signed extension to add its signer.",
              )}
            </Note>
          ) : (
            <div className="extension-trust-grid">
              {messageTask.map((signer) => (
                <article key={signer.key_id} className="extension-trust-card">
                  <div className="extension-card-main">
                    <ExtensionMark name={signer.name.trim() || signer.key_id} />
                    <div className="extension-card-copy">
                      <strong>{signer.name.trim() || t("Unnamed signer")}</strong>
                      <code className="extension-trust-key">{signer.key_id}</code>
                    </div>
                  </div>
                  <div className="extension-card-actions">
                    <ActionButton
                      disabled={disabled}
                      onClick={() => void action.renameTrust(signer.key_id, signer.name)}
                    >
                      {t("Rename…")}
                    </ActionButton>
                    <ActionButton
                      danger
                      disabled={disabled}
                      onClick={() => void action.revokeTrust(signer.key_id, signer.name)}
                    >
                      {busy === `trust:${signer.key_id}` ? t("Forgetting…") : t("Forget")}
                    </ActionButton>
                  </div>
                </article>
              ))}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function ExtensionDetails({
  plugin,
  update,
  permissionsOpen,
  onTogglePermissions,
}: {
  plugin: PluginInfo;
  update?: PluginUpdateInfo;
  permissionsOpen: boolean;
  onTogglePermissions: () => void;
}) {
  const t = useT();
  const apiHint = pluginApiHintKey(plugin.api, plugin.host_api);
  return (
    <div className="extension-card-details">
      <span className="plugin-id">
        {plugin.id} · {plugin.version} · {pluginOriginDescription(plugin)}
      </span>

      {update?.error && (
        <span className="plugin-error">
          {t("Update check failed: {0}", update.error)}
        </span>
      )}
      {update?.available && update.notes && (
        <span className="plugin-desc">{update.notes}</span>
      )}

      {languageMismatch(plugin) && (
        <span className="plugin-lang">
          {languageHint()}
          <span className="plugin-lang-now">
            {languageTag(plugin.lang ?? "en") ?? (plugin.lang ?? "en")}
          </span>
        </span>
      )}

      {plugin.error && <span className="plugin-error">{plugin.error}</span>}
      {!plugin.api_supported && apiHint === "update" && (
        <span className="plugin-error">
          {t("Please check for a software update or contact the developer.")}
        </span>
      )}
      {!plugin.api_supported && apiHint === "contact" && (
        <span className="plugin-error">{t("Please contact the developer.")}</span>
      )}

      <div className="extension-permission-summary">
        {plugin.capabilities.length > 0 ? (
          <span className="plugin-caps">
            {plugin.capabilities.map((capability) => (
              <span key={capability} className="cap" title={capability}>
                {ableForceName(capability) ?? capability}
              </span>
            ))}
          </span>
        ) : (
          <span className="plugin-desc">{t("It asks for no capabilities.")}</span>
        )}
        {plugin.capabilities.length > 0 && (
          <button
            type="button"
            className="extension-permission-toggle"
            aria-expanded={permissionsOpen}
            onClick={onTogglePermissions}
          >
            {permissionsOpen
              ? t("Hide permission list")
              : t("Show permission list")}
          </button>
        )}
      </div>
      {permissionsOpen && plugin.capabilities.length > 0 && (
        <div className="extension-permission-list">
          <p className="extension-permission-heading">
            {t("Permissions requested by this extension")}
          </p>
          <ul>
            {plugin.capabilities.map((capability) => (
              <li key={capability}>
                <div className="extension-permission-title">
                  <strong>{ableForceName(capability) ?? capability}</strong>
                  <code>{capability}</code>
                </div>
                <span>
                  {capabilityDescription(capability) ??
                    t("This permission is declared by the extension.")}
                </span>
              </li>
            ))}
            {plugin.allow_insecure_http && (
              <li>
                <div className="extension-permission-title">
                  <strong>{t("Allow insecure HTTP")}</strong>
                  <code>allowInsecureHttp</code>
                </div>
                <span>
                  {t(
                    "Permits plain HTTP in addition to HTTPS. Only enable this for extensions whose destination you trust.",
                  )}
                </span>
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
