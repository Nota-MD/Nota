

import { useCallback, useRef, useState } from "react";

import { api, type Settings } from "@/bridge/ipc";
import { t } from "@/i18n";
import type { SectionId } from "@/ui/settings/SettingsDialog";
import type { Toast } from "@/ui/Toasts";

export function useSettingsWindow({
  settings,
  toast,
}: {
  settings: Settings | null;
  toast: (message: string, level?: Toast["level"]) => void;
}) {
  const [open, setOpen] = useState(false);
  const [initialSection, setInitialSection] = useState<SectionId | null>(null);
  const openingExternal = useRef<Promise<void> | null>(null);
  const style = settings?.appearance.settings_window_style ?? "embedded";

  const openExternal = useCallback(() => {
    if (openingExternal.current) return;
    const request = api.window
      .openSettings()
      .catch((error) => {
        toast(t("Could not open the Preferences window: {0}", String(error)), "error");
      })
      .finally(() => {
        if (openingExternal.current === request) openingExternal.current = null;
      });
    openingExternal.current = request;
  }, [toast]);

  const setOpenFromMenu = useCallback(
    (value: boolean | ((current: boolean) => boolean)) => {
      const next = typeof value === "function" ? value(open) : value;
      if (next && !open && style === "external") {
        openExternal();
        return;
      }
      setInitialSection(null);
      setOpen(next);
    },
    [open, openExternal, style],
  );

  const close = useCallback(() => {
    setOpen(false);
    setInitialSection(null);
  }, []);

  return { open, initialSection, setOpenFromMenu, close };
}
