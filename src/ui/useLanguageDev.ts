import { useEffect, useRef, useState } from "react";

import { api, on } from "@/bridge/ipc";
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
  const reportErrorRef = useRef(reportError);
  reportErrorRef.current = reportError;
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
          const base = result.pack.base.trim();
          if (!base || base === "auto") return "en";
          const normalized = base.replace(/_/g, "-").toLowerCase();
          if (normalized === "en") return "en";
          if (normalized === "zh-cn") return "zh-CN";
          if (base !== "en" && base !== "zh-CN") {
            const catalog = await api.languagePacks.list().catch(() => null);
            const available = catalog?.packs.some(
              (pack) => pack.id.replace(/_/g, "-").toLowerCase() === normalized,
            );
            if (!available) return "en";
            const entries = await api.languagePacks
              .entries(base)
              .catch(() => null);
            if (!entries) return "en";
            registerLanguageTranslations(base, entries);
          }
          return base;
        });
    }

    void pendingEnsure
      .then((base) => {
        if (alive) setBaseLanguage(base);
      })
      .catch((error) => {
        pendingEnsure = null;
        if (alive) {
          reportErrorRef.current(
            t("Could not open the dev language pack: {0}", String(error)),
          );
        }
      });

    return () => {
      alive = false;
    };
  }, [enabled]);

  useEffect(() => {
    if (!enabled) return undefined;
    let dispose = false;
    let unlisten: (() => void) | null = null;
    void on<{ entries: Record<string, string> }>(
      "nota:language-dev-changed",
      (pack) => setDevTranslations(pack.entries),
    ).then((stop) => {
      if (dispose) stop();
      else unlisten = stop;
    });
    return () => {
      dispose = true;
      unlisten?.();
    };
  }, [enabled]);

  return baseLanguage;
}
