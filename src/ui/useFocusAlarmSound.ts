


































import { useEffect } from "react";
import type { UnlistenFn } from "@tauri-apps/api/event";

import { api, events, on } from "@/bridge/ipc";


const ALARM_DURATION_SECONDS = 2.4;

const PULSE_INTERVAL_SECONDS = 0.22;

const LOW_FREQUENCY_HZ = 880;
const HIGH_FREQUENCY_HZ = 1245;

const ALARM_VOLUME = 0.28;


let audioContext: AudioContext | null = null;

function getAudioContext(): AudioContext | null {
  if (audioContext) return audioContext;
  try {


    audioContext = new AudioContext();
    return audioContext;
  } catch {
    return null;
  }
}










export function primeFocusAlarmAudio(): void {
  const ctx = getAudioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    void ctx.resume().catch(() => {});
  }
}







export async function playFocusAlarmSound(): Promise<boolean> {
  const ctx = getAudioContext();
  if (!ctx) return false;




  if (ctx.state === "suspended") {
    try {
      await ctx.resume();
    } catch {
      return false;
    }
  }
  if (ctx.state !== "running") return false;

  try {
    const startTime = ctx.currentTime;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = "square";
    oscillator.connect(gain);
    gain.connect(ctx.destination);


    for (let i = 0; i * PULSE_INTERVAL_SECONDS < ALARM_DURATION_SECONDS; i++) {
      oscillator.frequency.setValueAtTime(
        i % 2 === 0 ? LOW_FREQUENCY_HZ : HIGH_FREQUENCY_HZ,
        startTime + i * PULSE_INTERVAL_SECONDS,
      );
    }




    gain.gain.setValueAtTime(0, startTime);
    gain.gain.linearRampToValueAtTime(ALARM_VOLUME, startTime + 0.03);
    gain.gain.setValueAtTime(
      ALARM_VOLUME,
      startTime + ALARM_DURATION_SECONDS - 0.2,
    );
    gain.gain.linearRampToValueAtTime(
      0,
      startTime + ALARM_DURATION_SECONDS,
    );

    oscillator.start(startTime);
    oscillator.stop(startTime + ALARM_DURATION_SECONDS + 0.02);
    return true;
  } catch {
    return false;
  }
}











export function useFocusAlarmSound(): void {
  useEffect(() => {
    let unmounted = false;
    let unsubscribe: UnlistenFn | null = null;

    on(events.focusBeep, () => {
      void playFocusAlarmSound().then((success) => {


        if (!success) void api.focus.beep().catch(() => {});
      });
    }).then((f) => {
      if (unmounted) f();
      else unsubscribe = f;
    });

    return () => {
      unmounted = true;
      unsubscribe?.();
    };
  }, []);
}
