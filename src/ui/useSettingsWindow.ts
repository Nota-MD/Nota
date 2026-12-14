

import { useCallback, useState } from "react";

import type { SectionId } from "@/ui/settings/SettingsDialog";

export function useSettingsWindow() {
  const [open, setOpen] = useState(false);
  const [initialSection, setInitialSection] = useState<SectionId | null>(null);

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

  return { open, initialSection, setOpenFromMenu, close };
}
