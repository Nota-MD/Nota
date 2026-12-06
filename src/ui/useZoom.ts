

























































































import { useCallback, useEffect, useMemo, useRef } from "react";
import { getCurrentWebview } from "@tauri-apps/api/webview";

import type { Settings } from "@/bridge/ipc";
import { showZoomHud } from "@/ui/zoom-hud-state";


const MIN_ZOOM = 50;
const MAX_ZOOM = 300;
const ZOOM_STEP = 10;


const MIN_EDITOR_FONT_SIZE = 12;
const MAX_EDITOR_FONT_SIZE = 32;
const EDITOR_FONT_SIZE_STEP = 1;

export const RECOMMENDED_EDITOR_FONT_SIZE = 15;


const autosaveDelayMs = 400;

function clampNumber(
  value: number,
  minimum: number,
  maximum: number,
  fallback: number,
): number {
  if (!Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.round(value)));
}

let warnedZoomFailure = false;








async function applyInterfaceZoom(percent: number) {
  try {
    await getCurrentWebview().setZoom(
      clampNumber(percent, MIN_ZOOM, MAX_ZOOM, 100) / 100,
    );
  } catch (e) {
    if (!warnedZoomFailure) {
      warnedZoomFailure = true;
      console.warn("[nota] Could not set interface zoom (expected outside Tauri):", e);
    }
  }
}








function applyEditorFontSize(pixels: number) {
  const root = document.documentElement;
  root.dataset.editorFontSize = "custom";
  root.style.setProperty(
    "--editor-font-size",
    `${clampNumber(
      pixels,
      MIN_EDITOR_FONT_SIZE,
      MAX_EDITOR_FONT_SIZE,
      RECOMMENDED_EDITOR_FONT_SIZE,
    )}px`,
  );
}


function useDebouncedAction(): {
  schedule: (action: () => void) => void;
  cancel: () => void;
} {
  const timeout = useRef<number | null>(null);
  const schedule = useCallback((action: () => void) => {
    if (timeout.current !== null) window.clearTimeout(timeout.current);
    timeout.current = window.setTimeout(() => {
      timeout.current = null;
      action();
    }, autosaveDelayMs);
  }, []);
  const cancel = useCallback(() => {
    if (timeout.current !== null) window.clearTimeout(timeout.current);
  }, []);




  return useMemo(() => ({ schedule, cancel }), [schedule, cancel]);
}








export interface ZoomActions {
  zoomIn: () => void;
  zoomOut: () => void;

  resetZoom: () => void;
}

export function useZoom(
  settings: Settings | null,
  updateSettings: (patch: Partial<Settings>) => Promise<void>,
): ZoomActions {
  const a = settings?.appearance ?? null;
  const initialZoom = a?.zoom ?? 100;



  const initialFontSize =
    settings?.ui_font_size ?? RECOMMENDED_EDITOR_FONT_SIZE;
  const allowWheelZoom = a?.ctrl_wheel_zoom ?? false;
  const target = a?.ctrl_wheel_target ?? "font_size";



  const settingsReady = a !== null;



  const currentZoom = useRef(
    clampNumber(initialZoom, MIN_ZOOM, MAX_ZOOM, 100),
  );
  const currentFontSize = useRef(
    clampNumber(
      initialFontSize,
      MIN_EDITOR_FONT_SIZE,
      MAX_EDITOR_FONT_SIZE,
      RECOMMENDED_EDITOR_FONT_SIZE,
    ),
  );
  const publishedHud = useRef({
    zoom: currentZoom.current,
    font: currentFontSize.current,
  });
  const setZoomRef = useRef<(value: number) => void>(() => {});
  const applyFontSizeRef = useRef<(value: number) => void>(() => {});


  const latestAppearance = useRef(a);
  latestAppearance.current = a;

  useEffect(() => {
    if (!settingsReady) return;
    currentZoom.current = clampNumber(initialZoom, MIN_ZOOM, MAX_ZOOM, 100);




    currentFontSize.current = clampNumber(
      initialFontSize,
      MIN_EDITOR_FONT_SIZE,
      MAX_EDITOR_FONT_SIZE,
      RECOMMENDED_EDITOR_FONT_SIZE,
    );
    void applyInterfaceZoom(initialZoom);
  }, [settingsReady, initialZoom, initialFontSize]);

  const zoomPersistence = useDebouncedAction();
  const fontSizePersistence = useDebouncedAction();

  const persistZoom = useCallback(
    (zoom: number) => {
      zoomPersistence.schedule(() => {


        const now = latestAppearance.current;
        if (!now) return;
        void updateSettings({ appearance: { ...now, zoom } });
      });
    },
    [updateSettings, zoomPersistence],
  );

  const persistUiFontSize = useCallback(
    (ui_font_size: number) => {
      fontSizePersistence.schedule(() => {
        const now = latestAppearance.current;
        if (!now) return;



        latestAppearance.current = { ...now, custom_font_size: true };
        void updateSettings({
          ui_font_size,
          appearance: { ...now, custom_font_size: true },
        });
      });
    },
    [updateSettings, fontSizePersistence],
  );








  const setZoom = useCallback(
    (value: number) => {
      const nextZoom = clampNumber(value, MIN_ZOOM, MAX_ZOOM, 100);

      if (nextZoom === currentZoom.current) return;
      currentZoom.current = nextZoom;
      void applyInterfaceZoom(nextZoom);
      persistZoom(nextZoom);
      publishedHud.current.zoom = nextZoom;
      showZoomHud(
        `${nextZoom}%`,
        () => setZoomRef.current(nextZoom + ZOOM_STEP),
        () => setZoomRef.current(nextZoom - ZOOM_STEP),
        () => setZoomRef.current(100),
      );
    },
    [persistZoom],
  );
  setZoomRef.current = setZoom;

  const setEditorFontSize = useCallback(
    (value: number) => {
      const nextFontSize = clampNumber(
        value,
        MIN_EDITOR_FONT_SIZE,
        MAX_EDITOR_FONT_SIZE,
        RECOMMENDED_EDITOR_FONT_SIZE,
      );
      if (nextFontSize === currentFontSize.current) return;
      currentFontSize.current = nextFontSize;
      applyEditorFontSize(nextFontSize);
      persistUiFontSize(nextFontSize);
      publishedHud.current.font = nextFontSize;
      showZoomHud(
        `${Math.round((nextFontSize / RECOMMENDED_EDITOR_FONT_SIZE) * 100)}%`,
        () => applyFontSizeRef.current(nextFontSize + EDITOR_FONT_SIZE_STEP),
        () => applyFontSizeRef.current(nextFontSize - EDITOR_FONT_SIZE_STEP),
        () => applyFontSizeRef.current(RECOMMENDED_EDITOR_FONT_SIZE),
      );
    },
    [persistUiFontSize],
  );
  applyFontSizeRef.current = setEditorFontSize;

  useEffect(() => {
    if (!settingsReady) return;
    const nextZoom = clampNumber(
      initialZoom,
      MIN_ZOOM,
      MAX_ZOOM,
      100,
    );
    const nextFont = clampNumber(
      initialFontSize,
      MIN_EDITOR_FONT_SIZE,
      MAX_EDITOR_FONT_SIZE,
      RECOMMENDED_EDITOR_FONT_SIZE,
    );
    if (nextZoom !== publishedHud.current.zoom) {
      publishedHud.current.zoom = nextZoom;
      showZoomHud(
        `${nextZoom}%`,
        () => setZoomRef.current(nextZoom + ZOOM_STEP),
        () => setZoomRef.current(nextZoom - ZOOM_STEP),
        () => setZoomRef.current(100),
      );
    }
    if (nextFont !== publishedHud.current.font) {
      publishedHud.current.font = nextFont;
      showZoomHud(
        `${Math.round((nextFont / RECOMMENDED_EDITOR_FONT_SIZE) * 100)}%`,
        () => applyFontSizeRef.current(nextFont + EDITOR_FONT_SIZE_STEP),
        () => applyFontSizeRef.current(nextFont - EDITOR_FONT_SIZE_STEP),
        () => applyFontSizeRef.current(RECOMMENDED_EDITOR_FONT_SIZE),
      );
    }
  }, [settingsReady, initialFontSize, initialZoom]);

  useEffect(() => {
    if (!allowWheelZoom) return;

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;


      e.preventDefault();

      if (target === "font_size") {
        setEditorFontSize(
          currentFontSize.current +
            (e.deltaY < 0 ? EDITOR_FONT_SIZE_STEP : -EDITOR_FONT_SIZE_STEP),
        );
        return;
      }




      setZoom(
        currentZoom.current + (e.deltaY < 0 ? ZOOM_STEP : -ZOOM_STEP),
      );
    };

    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    return () => window.removeEventListener("wheel", onWheel, { capture: true });


  }, [allowWheelZoom, target, setEditorFontSize, setZoom]);



  useEffect(
    () => () => {
      zoomPersistence.cancel();
      fontSizePersistence.cancel();
    },
    [zoomPersistence, fontSizePersistence],
  );


  //



  //




  return useMemo<ZoomActions>(
    () => ({
      zoomIn: () => {
        if (!settingsReady) return;
        setZoom(currentZoom.current + ZOOM_STEP);
      },
      zoomOut: () => {
        if (!settingsReady) return;
        setZoom(currentZoom.current - ZOOM_STEP);
      },
      resetZoom: () => {
        if (!settingsReady) return;
        setZoom(100);
      },
    }),
    [settingsReady, setZoom],
  );
}
