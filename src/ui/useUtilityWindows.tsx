import { useEffect, useState } from "react";

import { api, type Settings } from "@/bridge/ipc";
import { t } from "@/i18n";
import { DeferredAboutDialog, DeferredFirstRunGuide } from "@/ui/DeferredUi";
import type { Toast } from "@/ui/Toasts";
import { aboutPageFromParam, type AboutPage } from "@/ui/useDialogs";

const params = typeof window === "undefined" ? null : new URLSearchParams(window.location.search);
export const settingsOnly = params?.get("settings") === "1";
export const aboutOnly = params?.get("about") === "1";

export function useUtilityWindows({
  settingsOnly: inSettingsWindow,
  aboutOpen,
  aboutPage,
  closeAbout,
  style,
  toast,
}: {
  settingsOnly: boolean;
  aboutOpen: boolean;
  aboutPage: AboutPage;
  closeAbout: () => void;
  style: Settings["appearance"]["settings_window_style"] | undefined;
  toast: (message: string, level?: Toast["level"], ttlMs?: number) => void;
}): void {
  useEffect(() => {
    if (inSettingsWindow || style !== "external") return;
    void api.window.prepareAbout().catch(() => undefined);
    const timer = window.setTimeout(() => {
      void api.window.prepareSettings().catch(() => undefined);
    }, 700);
    return () => window.clearTimeout(timer);
  }, [inSettingsWindow, style]);

  useEffect(() => {
    if (!aboutOnly && aboutOpen && style === "external") {
      closeAbout();
      void api.window.openAbout(aboutPage).catch((error) => {
        toast(t("Could not open the About window: {0}", String(error)), "error");
      });
    }
  }, [aboutOpen, aboutPage, closeAbout, style, toast]);
}

export function StandaloneAboutWindow({
  debugMode,
  onSetDebugMode,
}: {
  debugMode: boolean;
  onSetDebugMode: (enabled: boolean) => void;
}) {
  const [guideOpen, setGuideOpen] = useState(false);

  return (
    <>
      {guideOpen ? (
        <DeferredFirstRunGuide
          presentation="full"
          onDone={() => setGuideOpen(false)}
        />
      ) : (
        <DeferredAboutDialog
          presentation="full"
          standalone
          initialPage={aboutPageFromParam(params?.get("page") ?? null)}
          onClose={() => void api.window.hideAbout()}
          onOpenGuide={() => setGuideOpen(true)}
          debugMode={debugMode}
          onSetDebugMode={onSetDebugMode}
        />
      )}
    </>
  );
}
