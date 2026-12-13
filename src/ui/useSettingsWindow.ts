

import { useCallback, useState } from "react";

import type { Settings } from "@/bridge/ipc";
import type { SectionId } from "@/ui/settings/SettingsDialog";
import type { Toast, ToastAction } from "@/ui/Toasts";
import { useUpdateNotifications } from "@/ui/useUpdateNotifications";

export function useSettingsWindow({
  settings,
  toast,
}: {
  settings: Settings | null;
  toast: (
    message: string,
    level?: Toast["level"],
    ttlMs?: number,
    action?: ToastAction,
  ) => void;
}) {
  const [open, setOpen] = useState(false);
  const [initialSection, setInitialSection] = useState<SectionId | null>(null);

  const openUpdateSettings = useCallback(() => {
    setInitialSection("general");
    setOpen(true);
  }, []);

  const setOpenFromMenu = useCallback(
    (value: boolean | ((current: boolean) => boolean)) => {
      const next = typeof value === "function" ? value(open) : value;
      setInitialSection(null);
      setOpen(next);
    },
    [open],
  );

  const close = useCallback(() => {
    setOpen(false);
    setInitialSection(null);
  }, []);

  useUpdateNotifications({ settings, toast, openUpdateSettings });

  return { open, initialSection, openUpdateSettings, setOpenFromMenu, close };
}
