import { useEffect, useState } from "react";

import { api } from "@/bridge/ipc";
import type { Settings } from "@/bridge/ipc";
import {
  currentInterfaceMessages,
  language,
  registerLanguageTranslations,
  setDevTranslations,
  t,
} from "@/i18n";

let pendingEnsure: Promise<string> | null = null;

export function useLanguageDev(
  settings: Settings | null,
  reportError: (message: string) => void,
): string {
  const [baseLanguage, setBaseLanguage] = useState("en");
  const enabled = Boolean(
    settings?.general.debug_mode &&
      settings.general.language_dev_mode &&
      settings.general.language === "dev",
  );

  useEffect(() => {
    if (!enabled) {
      pendingEnsure = null;
      setDevTranslations(null);
      setBaseLanguage("en");
      return undefined;
    }

    let alive = true;
    if (!pendingEnsure) {
      pendingEnsure = api.languageDev
        .ensure(language(), currentInterfaceMessages())
        .then(async (result) => {
          setDevTranslations(result.pack.entries);
          if (result.pack.base !== "en" && result.pack.base !== "zh-CN") {
            const entries = await api.languagePacks
              .entries(result.pack.base)
              .catch(() => null);
            if (entries) {
              registerLanguageTranslations(result.pack.base, entries);
            }
          }
          return result.pack.base;
        });
    }

    void pendingEnsure
      .then((base) => {
        if (alive) setBaseLanguage(base);
      })
      .catch((error) => {
        pendingEnsure = null;
        if (alive) {
          reportError(
            t("Could not open the dev language pack: {0}", String(error)),
          );
        }
      });

    return () => {
      alive = false;
    };
  }, [enabled, reportError]);

  return baseLanguage;
}
