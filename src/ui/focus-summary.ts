




























import type { FocusState } from "@/bridge/types";
import { t } from "@/i18n";
import type { tick } from "@/ui/chart-ticks";
import type { PanelShare, PanelShareStat } from "@/ui/panel-nodes";
import { sayTimeLength } from "@/ui/useForceFocus";


export interface FocusSample {

  seconds: number;

  balance: number;
}








export const MAX_FOCUS_SAMPLES = 900;









export const MIN_SUMMARY_SECONDS = 5;












export function appendFocusSample(
  samples: FocusSample[],
  state: FocusState,
): FocusSample[] {
  if (!state.running) {
    return samples.length === 0 ? samples : [];
  }
  const sample: FocusSample = {
    seconds: Math.round(state.elapsed_ms / 1000),
    balance: Math.round(state.balance_ms / 1000),
  };
  const last = samples[samples.length - 1];
  if (last && last.seconds >= sample.seconds) {
    return [...samples.slice(0, -1), sample];
  }
  const next = [...samples, sample];
  return next.length <= MAX_FOCUS_SAMPLES
    ? next
    : downsampleFocusSamples(next);
}












export function downsampleFocusSamples(samples: FocusSample[]): FocusSample[] {
  const result: FocusSample[] = [];
  for (let i = 0; i < samples.length; i += 2) {
    const before = samples[i]!;
    const after = samples[i + 1];
    if (!after) {
      result.push(before);
      break;
    }
    result.push(after.balance >= before.balance ? after : before);
  }
  return result;
}


export interface FocusSummary {

  elapsedSeconds: number;

  focusedSeconds: number;

  awaySeconds: number;

  alarmCount: number;

  samples: FocusSample[];
}







export function createFocusSummary(
  state: FocusState,
  samples: FocusSample[],
): FocusSummary {
  return {
    elapsedSeconds: Math.max(1, Math.round(state.elapsed_ms / 1000)),
    focusedSeconds: Math.max(0, Math.round(state.focused_ms / 1000)),
    awaySeconds: Math.max(0, Math.round(state.away_total_ms / 1000)),
    alarmCount: state.alarms,
    samples,
  };
}


export function shouldShowFocusSummary(summary: FocusSummary): boolean {
  return summary.elapsedSeconds >= MIN_SUMMARY_SECONDS;
}










export function focusRate(summary: FocusSummary): number | null {
  const trackedSeconds = summary.focusedSeconds + summary.awaySeconds;
  if (trackedSeconds <= 0) return null;
  return Math.round((summary.focusedSeconds / trackedSeconds) * 100);
}










export function formatDateTime(now: Date): string {
  const fill = (n: number) => String(n).padStart(2, "0");
  return t(
    "{0}-{1}-{2} {3}",
    String(now.getFullYear()),
    String(now.getMonth() + 1),
    String(now.getDate()),
    `${fill(now.getHours())}:${fill(now.getMinutes())}`,
  );
}


export function textItemTimeMoment(now: Date): string {
  const fill = (n: number) => String(n).padStart(2, "0");
  return (
    `${now.getFullYear()}${fill(now.getMonth() + 1)}${fill(now.getDate())}` +
    `-${fill(now.getHours())}${fill(now.getMinutes())}`
  );
}











export function focusChartTicks(samples: FocusSample[]): tick[] {
  if (samples.length < 2) return [];
  const totalSeconds = samples[samples.length - 1]!.seconds;
  return [
    { at: 0, label: sayTimeLength(0) },
    { at: 0.5, label: sayTimeLength((totalSeconds / 2) * 1000) },
    { at: 1, label: sayTimeLength(totalSeconds * 1000) },
  ];
}











export function createFocusShareCard(
  summary: FocusSummary,
  now: Date,
): PanelShare {


  const balanceSeconds = summary.samples.map((sample) => sample.balance);
  const point = balanceSeconds.length >= 2 ? balanceSeconds : [balanceSeconds[0] ?? 0, balanceSeconds[0] ?? 0];

  const rate = focusRate(summary);
  const threeCells: PanelShareStat[] = [
    { k: t("Session Length"), v: sayTimeLength(summary.elapsedSeconds * 1000), small: "" },
    { k: t("Focus Share"), v: rate === null ? "" : String(rate), small: rate === null ? "" : "%" },






    { k: t("Alarms"), v: String(summary.alarmCount), small: "" },
  ];

  return {
    title: t("Force Focus"),



    subtitle: "Focus Session",
    date: formatDateTime(now),
    label: t("You Focused For"),
    value: sayTimeLength(summary.focusedSeconds * 1000),
    unit: "",
    points: point,
    xTicks: focusChartTicks(summary.samples),
    xMinor: 0,
    shape: "curve",
    heat: null,
    less: "",
    more: "",
    stats: threeCells,
    foot: t(
      "This session you were away for {0}.",
      sayTimeLength(summary.awaySeconds * 1000),
    ),
    file: `nota-focus-${textItemTimeMoment(now)}.png`,
  };
}
