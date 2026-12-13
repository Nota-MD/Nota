import { useEffect } from "react";

import { api } from "@/bridge/ipc";

export function useNativeTitlebarColor(
  source: "document" | "ui",
  key: string,
): void {
  useEffect(() => {
    if (!/Macintosh|Mac OS X/i.test(navigator.userAgent)) return undefined;
    let cancelled = false;
    let refreshTimer: number | null = null;
    const applyColor = () => {
      if (cancelled) return;
      const name = source === "document" ? "--doc-bg" : "--bg";
      const color = getComputedStyle(document.documentElement)
        .getPropertyValue(name)
        .trim();
      if (!color) return;
      const probe = document.createElement("span");
      probe.style.color = color;
      probe.style.display = "none";
      document.body.append(probe);
      const resolved = getComputedStyle(probe).color;
      probe.remove();
      void api.window.setTitlebarColor(resolved).catch(() => undefined);
    };
    const schedule = () => {
      if (cancelled || refreshTimer !== null) return;
      refreshTimer = window.setTimeout(() => {
        refreshTimer = null;
        applyColor();
      }, 40);
    };
    const observer = new MutationObserver(schedule);
    observer.observe(document.head, {
      attributes: true,
      attributeFilter: ["href"],
      characterData: true,
      childList: true,
      subtree: true,
    });
    window.addEventListener("focus", schedule);
    schedule();
    return () => {
      cancelled = true;
      observer.disconnect();
      window.removeEventListener("focus", schedule);
      if (refreshTimer !== null) window.clearTimeout(refreshTimer);
    };
  }, [source, key]);
}
