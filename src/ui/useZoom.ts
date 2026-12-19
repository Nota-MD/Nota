

























































































import { useCallback, useEffect, useMemo, useRef } from "react";
import type { Settings } from "@/bridge/ipc";
import { events, on } from "@/bridge/ipc-events";
import { getCurrentWebview } from "@/bridge/platform";
import { showZoomHud } from "@/ui/zoom-hud-state";


const MIN_ZOOM = 50;
const MAX_ZOOM = 300;
const ZOOM_STEP = 10;
const PINCH_WHEEL_THRESHOLD = 18;
const PINCH_WHEEL_IDLE_MS = 180;
const GESTURE_WHEEL_GRACE_MS = 120;

interface NativePinchZoom {
  phase: "begin" | "update" | "end" | "cancel";
  scale: number;
}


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

export interface PinchWheelBudget {
  direction: -1 | 0 | 1;
  remainder: number;
  lastAt: number | null;
}

export function newPinchWheelBudget(): PinchWheelBudget {
  return { direction: 0, remainder: 0, lastAt: null };
}

export function consumePinchWheelZoom(
  budget: PinchWheelBudget,
  deltaY: number,
  now: number,
): number {
  if (!Number.isFinite(deltaY) || Math.abs(deltaY) < 0.01) return 0;
  if (
    budget.lastAt !== null &&
    now - budget.lastAt > PINCH_WHEEL_IDLE_MS
  ) {
    budget.direction = 0;
    budget.remainder = 0;
  }
  budget.lastAt = now;
  const direction: -1 | 1 = deltaY < 0 ? 1 : -1;
  if (budget.direction !== 0 && budget.direction !== direction) {
    budget.remainder = 0;
  }
  budget.direction = direction;
  budget.remainder += Math.abs(deltaY);
  const steps = Math.min(
    4,
    Math.floor(budget.remainder / PINCH_WHEEL_THRESHOLD),
  );
  if (steps > 0) {
    budget.remainder -= steps * PINCH_WHEEL_THRESHOLD;
  }
  return direction * steps;
}

export function pinchGestureZoomPercent(
  baseZoom: number,
  scale: number,
): number | null {
  if (
    !Number.isFinite(baseZoom) ||
    !Number.isFinite(scale) ||
    baseZoom <= 0 ||
    scale <= 0
  ) {
    return null;
  }
  const stepped =
    Math.round((baseZoom * scale) / ZOOM_STEP) * ZOOM_STEP;
  return clampNumber(stepped, MIN_ZOOM, MAX_ZOOM, 100);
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
    let controlHeld = false;
    let gestureActive = false;
    let gestureBaseZoom = currentZoom.current;
    let gestureSeenAt = Number.NEGATIVE_INFINITY;
    const pinchBudget = newPinchWheelBudget();
    let nativePinchActive = false;
    let nativePinchBaseZoom = currentZoom.current;
    let stopped = false;
    let stopNativePinch: (() => void) | null = null;

    const onControlDown = (event: KeyboardEvent) => {
      if (event.key === "Control") controlHeld = true;
    };
    const onControlUp = (event: KeyboardEvent) => {
      if (event.key === "Control") controlHeld = false;
    };
    const resetControl = () => {
      controlHeld = false;
    };

    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey) return;

      e.preventDefault();
      const now = performance.now();
      if (
        gestureActive ||
        now - gestureSeenAt < GESTURE_WHEEL_GRACE_MS
      ) {
        return;
      }

      if (!controlHeld) {
        const steps = consumePinchWheelZoom(pinchBudget, e.deltaY, now);
        if (steps !== 0) {
          setZoom(currentZoom.current + steps * ZOOM_STEP);
        }
        return;
      }

      if (!allowWheelZoom || e.deltaY === 0) return;

      const direction = e.deltaY < 0 ? 1 : -1;

      if (target === "font_size") {
        setEditorFontSize(
          currentFontSize.current +
            direction * EDITOR_FONT_SIZE_STEP,
        );
        return;
      }
      setZoom(
        currentZoom.current + direction * ZOOM_STEP,
      );
    };

    const onGestureStart = (event: Event) => {
      event.preventDefault();
      gestureActive = true;
      gestureSeenAt = performance.now();
      gestureBaseZoom = currentZoom.current;
      pinchBudget.direction = 0;
      pinchBudget.remainder = 0;
    };
    const onGestureChange = (event: Event) => {
      event.preventDefault();
      const scale = (event as Event & { scale?: unknown }).scale;
      if (typeof scale !== "number") return;
      gestureSeenAt = performance.now();
      if (!gestureActive) {
        gestureActive = true;
        gestureBaseZoom = currentZoom.current;
      }
      const next = pinchGestureZoomPercent(gestureBaseZoom, scale);
      if (next !== null) setZoom(next);
    };
    const onGestureEnd = (event: Event) => {
      event.preventDefault();
      gestureActive = false;
      gestureSeenAt = performance.now();
    };

    void on<NativePinchZoom>(events.pinchZoom, (payload) => {
      if (stopped) return;
      if (payload.phase === "begin") {
        nativePinchActive = true;
        nativePinchBaseZoom = currentZoom.current;
        gestureSeenAt = performance.now();
        return;
      }
      if (payload.phase === "update") {
        if (!nativePinchActive) {
          nativePinchActive = true;
          nativePinchBaseZoom = currentZoom.current;
        }
        gestureSeenAt = performance.now();
        const next = pinchGestureZoomPercent(
          nativePinchBaseZoom,
          payload.scale,
        );
        if (next !== null) setZoom(next);
        return;
      }
      nativePinchActive = false;
      gestureSeenAt = performance.now();
    })
      .then((unlisten) => {
        if (stopped) unlisten();
        else stopNativePinch = unlisten;
      })
      .catch(() => {});

    window.addEventListener("wheel", onWheel, { passive: false, capture: true });
    window.addEventListener("keydown", onControlDown, { capture: true });
    window.addEventListener("keyup", onControlUp, { capture: true });
    window.addEventListener("blur", resetControl);
    document.addEventListener("visibilitychange", resetControl);
    window.addEventListener("gesturestart", onGestureStart, {
      passive: false,
      capture: true,
    });
    window.addEventListener("gesturechange", onGestureChange, {
      passive: false,
      capture: true,
    });
    window.addEventListener("gestureend", onGestureEnd, {
      passive: false,
      capture: true,
    });
    return () => {
      stopped = true;
      stopNativePinch?.();
      window.removeEventListener("wheel", onWheel, { capture: true });
      window.removeEventListener("keydown", onControlDown, { capture: true });
      window.removeEventListener("keyup", onControlUp, { capture: true });
      window.removeEventListener("blur", resetControl);
      document.removeEventListener("visibilitychange", resetControl);
      window.removeEventListener("gesturestart", onGestureStart, { capture: true });
      window.removeEventListener("gesturechange", onGestureChange, { capture: true });
      window.removeEventListener("gestureend", onGestureEnd, { capture: true });
    };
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
