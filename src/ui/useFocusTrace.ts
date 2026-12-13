
































import { useCallback, useEffect, useRef, useState } from "react";

import type { FocusState } from "@/bridge/types";
import {
  appendFocusSample,
  createFocusSummary,
  shouldShowFocusSummary,
  type FocusSample,
  type FocusSummary,
} from "@/ui/focus-summary";

export interface FocusTrace {






  summary: FocusSummary | null;

  measuredAt: Date | null;

  clear: () => void;
}

export function useFocusTrace(state: FocusState | null): FocusTrace {
  const samples = useRef<FocusSample[]>([]);
  const lastState = useRef<FocusState | null>(null);
  const wasRunning = useRef(false);

  const [summary, setSummary] = useState<FocusSummary | null>(null);
  const [measuredAt, setMeasuredAt] = useState<Date | null>(null);

  useEffect(() => {
    if (!state) return;

    if (!state.running) {




      if (!wasRunning.current) return;
      wasRunning.current = false;

      const snapshot = lastState.current;
      lastState.current = null;
      const completedSamples = samples.current;
      samples.current = [];

      if (!snapshot) return;
      const nextSummary = createFocusSummary(snapshot, completedSamples);


      if (!shouldShowFocusSummary(nextSummary)) return;
      setSummary(nextSummary);
      setMeasuredAt(new Date());
      return;
    }

    samples.current = appendFocusSample(samples.current, state);
    lastState.current = state;
    wasRunning.current = true;
  }, [state]);

  const clear = useCallback(() => {
    setSummary(null);
    setMeasuredAt(null);
  }, []);

  return { summary, measuredAt, clear };
}
