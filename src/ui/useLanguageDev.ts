import { useEffect } from "react";

import { api } from "@/bridge/ipc";
import type { Settings } from "@/bridge/ipc";
import {
  currentInterfaceMessages,
  language,
  setDevTranslations,
  t,
} from "@/i18n";

let pendingEnsure: Promise<void> | null = null;

export function useLanguageDev(
  settings: Settings | null,
  reportError: (message: string) => void,
): void {
  const enabled = Boolean(
    settings?.general.debug_mode && settings.general.language_dev_mode,
  );

  useEffect(() => {
    if (!enabled) {
      pendingEnsure = null;
      setDevTranslations(null);
      return;
    }

    let alive = true;
    if (!pendingEnsure) {
      pendingEnsure = api.languageDev
        .ensure(language(), currentInterfaceMessages())
        .then((result) => {
          setDevTranslations(result.pack.entries);
        });
    }

    void pendingEnsure.catch((error) => {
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
}
