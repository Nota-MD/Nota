import { useCallback } from "react";

import { api } from "@/bridge/ipc";
import { setDevTranslations, useT } from "@/i18n";
import { open, save } from "@/ui/file-picker";
import type { Toast } from "@/ui/Toasts";
import type { ConfirmAnswer, ConfirmRequest } from "@/ui/useDialogs";

export function useLanguagePackFiles({
  askConfirm,
  toast,
}: {
  askConfirm: (request: ConfirmRequest) => Promise<ConfirmAnswer>;
  toast: (message: string, level?: Toast["level"]) => void;
}) {
  const t = useT();

  const importLanguagePack = useCallback(async () => {
    try {
      const path = await open({
        title: t("Import dev language pack"),
        filters: [
          {
            name: t("Nota language pack"),
            extensions: ["nota-language", "toml"],
          },
        ],
      });
      if (!path) return;
      const existing = await api.languageDev.load();
      if (existing) {
        const answer = await askConfirm({
          title: t("Replace the dev language pack?"),
          message: t(
            "The imported file will replace the current dev pack. A backup of the previous pack is kept.",
          ),
          confirmLabel: t("Import and replace"),
        });
        if (answer !== "confirm") return;
      }
      const pack = await api.languageDev.import(path);
      setDevTranslations(pack.entries);
      toast(t("The dev language pack was imported."), "success");
    } catch (error) {
      toast(t("Could not import the language pack: {0}", String(error)), "error");
    }
  }, [askConfirm, t, toast]);

  const exportLanguagePack = useCallback(async () => {
    try {
      const path = await save({
        title: t("Export dev language pack"),
        defaultPath: "dev.nota-language",
        filters: [
          { name: t("Nota language pack"), extensions: ["nota-language"] },
        ],
      });
      if (!path) return;
      await api.languageDev.export(path);
      toast(t("The dev language pack was exported."), "success");
    } catch (error) {
      toast(t("Could not export the language pack: {0}", String(error)), "error");
    }
  }, [t, toast]);

  return { importLanguagePack, exportLanguagePack };
}
