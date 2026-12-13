import { useEffect } from "react";

import { api } from "@/bridge/ipc";

export function useNativeTitlebarColor(
  source: "document" | "ui",
  key: string,
): void {
  useEffect(() => {
    if (!/Macintosh|Mac OS X/i.test(navigator.userAgent)) return undefined;
    let cancelled = false;
    let timers: number[] = [];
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
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        timers = [80, 360].map((delay) => window.setTimeout(applyColor, delay));
      });
    });
    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      timers.forEach((timer) => window.clearTimeout(timer));
    };
  }, [source, key]);
}
