
























































import { useEffect, useRef, useState } from "react";

import type {
  DocThemeInfo,
  PluginInfo,
  PluginUpdateInfo,
  Settings,
  UiStyleInfo,
  trustRecord,
} from "@/bridge/ipc";
import { useT } from "@/i18n";
import type { MenuSpec } from "@/ui/commands";
import { DialogClose } from "@/ui/DialogClose";
import { Icon, type iconName } from "@/ui/Icon";
import { useModalTrap } from "@/ui/useModalTrap";
import type { pluginAction } from "@/ui/usePlugins";
import { QueryProvider, SearchField } from "./primitives";
import {
  visibleSettingsSections,
  type SectionId,
} from "./section-policy";
import { AdvancedPane } from "./panes/AdvancedPane";
import { AppearancePane } from "./panes/AppearancePane";
import { DocThemePane } from "./panes/DocThemePane";
import { EditorPane } from "./panes/EditorPane";
import { ExportPane } from "./panes/ExportPane";
import { ExtensionsPane } from "./panes/ExtensionsPane";
import { FilesPane } from "./panes/FilesPane";
import { FocusPane } from "./panes/FocusPane";
import { GeneralPane } from "./panes/GeneralPane";
import { ImagePane } from "./panes/ImagePane";
import { MarkdownPane } from "./panes/MarkdownPane";
import { PluginSettingsPane } from "./panes/PluginSettingsPane";
import { ShortcutsPane } from "./panes/ShortcutsPane";
import type { PaneProps } from "./panes/props";

export type { SectionId } from "./section-policy";
















const SECTIONS: Record<SectionId, iconName> = {
  general: "nota-configure-symbolic",
  editing: "nota-edit-symbolic",
  appearance: "nota-window-symbolic",
  filesOutput: "nota-document-export-symbolic",
  extensions: "nota-plugin-symbolic",
  shortcuts: "nota-keys-symbolic",
  advanced: "nota-advanced-symbolic",
};








interface Props {
  settings: Settings;

  onChange: (patch: Partial<Settings>) => void | Promise<void>;
  onClose: () => void;

  docThemes: DocThemeInfo[];
  onOpenThemesDir: () => void;
  /** Rescan document themes after files are copied into the theme directory. */
  onRefreshThemes: () => void;

  uiStyles: UiStyleInfo[];

  onOpenStylesDir: () => void;

  onRefreshUiStyles: () => void;
  onImportTheme: () => void;
  onImportTyporaTheme: () => void;

  onOpenConfigDir: () => void;

  onResetSettings: () => void;







  onClearRecent: () => void;
  /** Restore recovery copies from the application data directory. */
  onRestoreDrafts: () => void;




  menus: readonly MenuSpec[];









  plugins: PluginInfo[];

  pluginTrust: trustRecord[];

  pluginUpdate: PluginUpdateInfo[];

  pluginAction: pluginAction;
  onImportLanguagePack: () => void;
  onExportLanguagePack: () => void;

  debugMode: boolean;

  initialSection?: SectionId | null;
  /** Render as the complete surface of a dedicated native Preferences window. */
  standalone?: boolean;
}

export function SettingsDialog({
  settings,
  onChange,
  onClose,
  docThemes,
  onOpenThemesDir,
  onRefreshThemes,
  uiStyles,
  onOpenStylesDir,
  onRefreshUiStyles,
  onImportTheme,
  onImportTyporaTheme,
  onOpenConfigDir,
  onResetSettings,
  onClearRecent,
  onRestoreDrafts,
  menus,
  plugins,
  pluginTrust,
  pluginUpdate,
  pluginAction,
  onImportLanguagePack,
  onExportLanguagePack,
  debugMode,
  initialSection,
  standalone = false,
}: Props) {


  const t = useT();










  const pageName: Record<SectionId, string> = {
    general: t("General"),
    editing: t("Editing"),
    appearance: t("Appearance"),
    filesOutput: t("Files & Output"),
    extensions: t("Extensions"),
    shortcuts: t("Shortcuts"),
    advanced: t("Advanced"),
  };
  const extensionsEnabled = settings.general.extensions_enabled;
  const visibleOrder = visibleSettingsSections(settings.appearance.chrome_mode, {
    extensionsEnabled,
    developerMode: debugMode,
  });

  const panelRef = useRef<HTMLDivElement>(null);
  const openingWindowStyle = "embedded" as const;













  const [section, setSection] = useState<SectionId>(initialSection ?? "appearance");
  useEffect(() => {
    if (initialSection) setSection(initialSection);
  }, [initialSection]);
  const [query, setQuery] = useState("");
  useEffect(() => {
    if (!visibleOrder.includes(section)) {
      setSection("general");
    }
  }, [section, visibleOrder]);
  const currentSection = visibleOrder.includes(section) ? section : "general";



  const normalized = query.trim().toLowerCase();
  const searching = normalized.length > 0;

  useEffect(() => {
    panelRef.current?.focus();
  }, []);


  //





  useModalTrap(panelRef, { onEscape: onClose });


  const paneFor = (id: SectionId) => {
    const props: PaneProps = {
      settings,
      settingsPresentation: standalone ? "full" : "embedded",
      onChange,
      docThemes,
      onOpenThemesDir,
      onRefreshThemes,
      uiStyles,
      onOpenStylesDir,
      onRefreshUiStyles,
      onImportTheme,
      onImportTyporaTheme,
      onOpenConfigDir,
      onResetSettings,
      onImportLanguagePack,
      onExportLanguagePack,
      onClearRecent,
      onRestoreDrafts,
      menus,
    };
    switch (id) {
      case "general":
        return <GeneralPane {...props} />;
      case "editing":
        return (
          <>
            <EditorPane {...props} />
            <MarkdownPane {...props} />
            <FocusPane {...props} />
          </>
        );
      case "appearance":
        return (
          <>
            <AppearancePane {...props} />
            <DocThemePane {...props} />
          </>
        );
      case "filesOutput":
        return (
          <>
            <FilesPane {...props} />
            <ImagePane {...props} />
            <ExportPane {...props} />
          </>
        );
      case "extensions":
        return (
          <>
            <PluginSettingsPane plugins={plugins} action={pluginAction} />
            <ExtensionsPane
              plugins={plugins}
              messageTask={pluginTrust}
              updates={pluginUpdate}
              action={pluginAction}
            />
          </>
        );
      case "shortcuts":
        return <ShortcutsPane menus={menus} settings={settings} onChange={onChange} />;
      case "advanced":
        return <AdvancedPane {...props} debugMode={debugMode} />;
      default:
        return <GeneralPane {...props} />;
    }
  };

  return (

    <div
      className={standalone ? "settings-standalone-root" : "confirm-backdrop"}
      data-settings-window-style={standalone ? "full" : openingWindowStyle}
      onMouseDown={standalone ? undefined : onClose}
    >
      <div
        ref={panelRef}
        className="settings-shell"
        data-settings-window-style={standalone ? "full" : openingWindowStyle}
        data-settings-standalone={standalone || undefined}
        role="dialog"
        aria-modal="true"
        aria-label={t("Settings")}
        tabIndex={-1}
        onMouseDown={(e) => e.stopPropagation()}
      >
        {!standalone && <DialogClose onClose={onClose} />}
        <aside className="settings-nav">
          <div className="settings-nav-search">
            <SearchField value={query} onChange={setQuery} />
          </div>

          <nav className="settings-nav-list" aria-label={t("Settings sections")}>
            {visibleOrder.map((id) => (
              <button
                key={id}
                type="button"
                className="stg-nav-item"


                data-active={!searching && currentSection === id}
                onClick={() => {


                  setQuery("");
                  setSection(id);
                }}
              >
                {


                                                       }
                <Icon name={SECTIONS[id]} size={20} />
                {pageName[id]}
              </button>
            ))}
          </nav>

        </aside>

        <div className="settings-content" data-searching={searching || undefined}>
          <p className="stg-search-empty">
            {t("No settings match “{0}”.", query.trim())}
          </p>
          <QueryProvider value={normalized}>
            {searching
              ? visibleOrder.map((id) => (
                  <section className="settings-page" data-page={id} key={id}>
                    {paneFor(id)}
                  </section>
                ))
              : (
                  <section className="settings-page" data-page={currentSection}>
                    {paneFor(currentSection)}
                  </section>
                )}
          </QueryProvider>
        </div>
      </div>
    </div>
  );
}
