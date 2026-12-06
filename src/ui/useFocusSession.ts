































import { useCallback, useMemo } from "react";

import type { Settings } from "@/bridge/types";
import type { FocusSummary } from "@/ui/focus-summary";
import type { ConfirmAnswer, ConfirmRequest } from "@/ui/useDialogs";
import {
  primeFocusAlarmAudio,
  useFocusAlarmSound,
} from "@/ui/useFocusAlarmSound";
import { useForceFocus, type ForceFocusOutput } from "@/ui/useForceFocus";
import { useFocusIntro } from "@/ui/useFocusIntro";
import { useFocusTrace } from "@/ui/useFocusTrace";








export interface FocusSummaryValue {
  total: FocusSummary;
  now: Date;
}

export interface FocusSessionOutput {

  focusState: ForceFocusOutput["state"];

  focusRunning: boolean;

  toggleFocusSession: () => void;

  focusSummary: FocusSummaryValue | null;

  closeFocusSummary: () => void;
}

export function useFocusSession({
  askConfirm,
  settings,
  updateSettings,
}: {
  askConfirm: (req: ConfirmRequest) => Promise<ConfirmAnswer>;
  settings: Settings | null;
  updateSettings: (patch: Partial<Settings>) => void;
}): FocusSessionOutput {
  const { state: focusState, start: startFocus, stop: stopFocus } =
    useForceFocus();
  useFocusAlarmSound();
  const runFocusIntro = useFocusIntro(askConfirm, settings, updateSettings);




  const {
    summary: accumulatedFocus,
    measuredAt,
    clear: clearFocusSummary,
  } = useFocusTrace(focusState);

  const focusSummary = useMemo(
    () =>
      accumulatedFocus && measuredAt
        ? { total: accumulatedFocus, now: measuredAt }
        : null,
    [accumulatedFocus, measuredAt],
  );












  const focusRunning = focusState?.running ?? false;
  const toggleFocusSession = useCallback(() => {
    if (focusRunning) {
      void stopFocus();
      return;
    }



    //




    primeFocusAlarmAudio();
    void runFocusIntro(async () => {
      await startFocus();
    });
  }, [focusRunning, stopFocus, startFocus, runFocusIntro]);

  return {
    focusState,
    focusRunning,
    toggleFocusSession,
    focusSummary,
    closeFocusSummary: clearFocusSummary,
  };
}
