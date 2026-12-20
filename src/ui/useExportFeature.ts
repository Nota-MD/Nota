import { useMemo } from "react";

import type { ExportSettings, Settings } from "@/bridge/ipc";
import { defaultExportSettings } from "@/ui/export-templates";
import { documentExportLayout } from "@/ui/export-layout";
import { useExport, type exportWiring, type exportApi } from "@/ui/useExport";

interface input extends Omit<exportWiring, "exportSettings" | "pageLayout"> {

  exportSettings?: ExportSettings;
  settings?: Settings | null;
}

export interface exportFeatureApi extends exportApi {
  exportSettings: ExportSettings;
}

export function useExportFeature(input: input): exportFeatureApi {
  const { exportSettings: giveFixed, settings, ...wiring } = input;
  const exportSettings = giveFixed ?? defaultExportSettings;
  const pageLayout = useMemo(() => documentExportLayout(settings), [settings]);
  return {
    ...useExport({ ...wiring, exportSettings, pageLayout }),
    exportSettings,
  };
}
