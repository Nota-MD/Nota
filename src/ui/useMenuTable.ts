






























import { useMemo } from "react";

import type { CustomExporter } from "@/bridge/ipc";
import { ApplyKeyOverrides, type MenuSpec } from "@/ui/commands";
import { injectExporter } from "@/ui/export-menu";
import { noteEnterRecentTextItem } from "@/ui/recentMenu";

export interface menuTableInput {

  allMenus: MenuSpec[];






  recent: readonly string[];

  cover: Record<string, string> | undefined;

  exporter: readonly CustomExporter[];
}

export function useMenuTable({
  allMenus,
  recent,
  cover,
  exporter,
}: menuTableInput): readonly MenuSpec[] {
  return useMemo(
    () =>
      ApplyKeyOverrides(
        noteEnterRecentTextItem(injectExporter(allMenus, exporter), recent),
        cover ?? {},
      ),
    [allMenus, recent, cover, exporter],
  );
}
