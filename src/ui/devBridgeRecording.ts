import type { DevBridgeInputHost } from "@/ui/devBridgeInputTypes";

const DEFAULT_MAX_ACTIONS = 10_000;
const DEFAULT_MAX_DURATION_MS = 15 * 60 * 1000;
const DEFAULT_WAIT_THRESHOLD_MS = 80;
const TEXT_BREAK_MS = 500;

type Modifier = "altKey" | "ctrlKey" | "metaKey" | "shiftKey";

export type RecordedInputAction =
  | { type: "focus" }
  | { type: "text"; text: string; interval: number }
  | { type: "key"; key: string; modifiers?: Modifier[] }
  | { type: "shortcut"; keys: string }
  | { type: "wait"; ms: number };

export interface RecordedInputScript {
  actions: RecordedInputAction[];
  recordedAt: string;
  durationMs: number;
  platform: string;
  truncated: boolean;
}

interface RecorderOptions {
  maxActions?: number;
  maxDurationMs?: number;
  waitThresholdMs?: number;
}

function boundedInteger(
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
): number {
  return Number.isSafeInteger(value) && Number(value) >= minimum && Number(value) <= maximum
    ? Number(value)
    : fallback;
}

function graphemeCount(text: string): number {
  if (typeof Intl.Segmenter !== "function") return Array.from(text).length;
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  return Array.from(segmenter.segment(text)).length;
}

export class DevBridgeInputRecorder {
  private readonly actions: RecordedInputAction[] = [{ type: "focus" }];
  private readonly startedAt: number;
  private readonly maxActions: number;
  private readonly maxDurationMs: number;
  private readonly waitThresholdMs: number;
  private lastActionAt: number;
  private textIndex = -1;
  private textStartedAt = 0;
  private textLength = 0;
  private truncated = false;

  constructor(startedAt: number, options: RecorderOptions = {}) {
    this.startedAt = startedAt;
    this.lastActionAt = startedAt;
    this.maxActions = boundedInteger(options.maxActions, DEFAULT_MAX_ACTIONS, 1, DEFAULT_MAX_ACTIONS);
    this.maxDurationMs = boundedInteger(
      options.maxDurationMs,
      DEFAULT_MAX_DURATION_MS,
      1_000,
      DEFAULT_MAX_DURATION_MS,
    );
    this.waitThresholdMs = boundedInteger(
      options.waitThresholdMs,
      DEFAULT_WAIT_THRESHOLD_MS,
      0,
      2_000,
    );
  }

  recordText(text: string, timestamp: number): void {
    if (!text || !this.accepting(timestamp)) return;
    const gap = Math.max(0, timestamp - this.lastActionAt);
    const current = this.textIndex >= 0 ? this.actions[this.textIndex] : null;
    if (current?.type === "text" && gap <= TEXT_BREAK_MS) {
      current.text += text;
      this.textLength += graphemeCount(text);
      current.interval = Math.max(
        0,
        Math.min(2_000, Math.round((timestamp - this.textStartedAt) / Math.max(1, this.textLength - 1))),
      );
      this.lastActionAt = timestamp;
      return;
    }

    this.flushText();
    this.addWait(gap);
    if (!this.push({ type: "text", text, interval: 0 })) return;
    this.textIndex = this.actions.length - 1;
    this.textStartedAt = timestamp;
    this.textLength = graphemeCount(text);
    this.lastActionAt = timestamp;
  }

  recordKey(key: string, modifiers: Modifier[], timestamp: number): void {
    if (!key || !this.accepting(timestamp)) return;
    this.flushText();
    this.addWait(Math.max(0, timestamp - this.lastActionAt));
    this.push({
      type: "key",
      key,
      ...(modifiers.length > 0 ? { modifiers } : {}),
    });
    this.lastActionAt = timestamp;
  }

  recordShortcut(keys: string, timestamp: number): void {
    if (!keys || !this.accepting(timestamp)) return;
    this.flushText();
    this.addWait(Math.max(0, timestamp - this.lastActionAt));
    this.push({ type: "shortcut", keys });
    this.lastActionAt = timestamp;
  }

  finish(timestamp: number): RecordedInputScript {
    this.flushText();
    if (timestamp - this.startedAt > this.maxDurationMs) this.truncated = true;
    return {
      actions: [...this.actions],
      recordedAt: new Date().toISOString(),
      durationMs: Math.max(0, Math.round(timestamp - this.startedAt)),
      platform: typeof navigator === "undefined" ? "" : navigator.platform,
      truncated: this.truncated,
    };
  }

  private accepting(timestamp: number): boolean {
    if (this.truncated) return false;
    if (timestamp - this.startedAt > this.maxDurationMs) {
      this.truncated = true;
      return false;
    }
    return true;
  }

  private addWait(gap: number): void {
    if (gap < this.waitThresholdMs || this.actions.length >= this.maxActions) return;
    this.push({ type: "wait", ms: Math.min(15 * 60 * 1000, Math.round(gap)) });
  }

  private flushText(): void {
    this.textIndex = -1;
    this.textStartedAt = 0;
    this.textLength = 0;
  }

  private push(action: RecordedInputAction): boolean {
    if (this.actions.length >= this.maxActions) {
      this.truncated = true;
      return false;
    }
    this.actions.push(action);
    return true;
  }
}

interface ActiveRecording {
  sessionId: string;
  recorder: DevBridgeInputRecorder;
  remove: () => void;
}

let activeRecording: ActiveRecording | null = null;
let recentSpecialKey: { key: string; at: number } | null = null;
let suppressBeforeInputUntil = 0;
let composing = false;
let compositionEndedAt = 0;

function sessionId(): string {
  return typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
}

function editorEvent(event: Event): boolean {
  const target = event.target;
  const editor = document.querySelector(".editor-pane");
  return target instanceof Node && editor?.contains(target) === true;
}

function keyModifiers(event: KeyboardEvent): Modifier[] {
  const values: Modifier[] = [];
  if (event.ctrlKey) values.push("ctrlKey");
  if (event.shiftKey) values.push("shiftKey");
  if (event.altKey) values.push("altKey");
  if (event.metaKey) values.push("metaKey");
  return values;
}

function shortcutText(event: KeyboardEvent): string | null {
  if (!event.ctrlKey && !event.metaKey && !event.altKey) return null;
  if (["Control", "Shift", "Alt", "Meta"].includes(event.key)) return null;
  if (event.ctrlKey && ["c", "v", "x"].includes(event.key.toLowerCase())) return null;
  const code = event.code;
  const key =
    /^Key[A-Z]$/.test(code)
      ? code.slice(3)
      : /^Digit[0-9]$/.test(code)
        ? code.slice(5)
        : /^F\d+$/.test(code)
          ? code
          : event.key === " "
            ? "Space"
            : event.key.length === 1
              ? event.key.toUpperCase()
              : event.key;
  const parts = [
    event.ctrlKey ? "Ctrl" : "",
    event.shiftKey ? "Shift" : "",
    event.altKey ? "Alt" : "",
    event.metaKey ? "Meta" : "",
    key,
  ].filter(Boolean);
  return parts.join("+");
}

const specialKeys = new Set([
  "ArrowLeft",
  "ArrowRight",
  "ArrowUp",
  "ArrowDown",
  "Backspace",
  "Delete",
  "End",
  "Enter",
  "Escape",
  "Home",
  "PageDown",
  "PageUp",
  "Tab",
]);

function recent(key: string, timestamp: number): boolean {
  return recentSpecialKey?.key === key && timestamp - recentSpecialKey.at <= 150;
}

export function startDevBridgeRecording(
  host: DevBridgeInputHost,
  args: Record<string, unknown> = {},
): Record<string, unknown> {
  if (activeRecording) {
    if (args.replace !== true) throw new Error("An input recording is already active");
    activeRecording.remove();
    activeRecording = null;
  }
  const startedAt = performance.now();
  const recorder = new DevBridgeInputRecorder(startedAt, {
    maxActions: args.maxActions as number | undefined,
    maxDurationMs: args.maxDurationMs as number | undefined,
    waitThresholdMs: args.waitThresholdMs as number | undefined,
  });
  const ignoreShortcut =
    typeof args.ignoreShortcut === "string"
      ? args.ignoreShortcut.trim().toUpperCase()
      : "";
  const id = sessionId();
  host.focus();

  const onKeyDown = (event: KeyboardEvent) => {
    if (!event.isTrusted || event.isComposing || composing || !editorEvent(event)) return;
    const now = performance.now();
    const shortcut = shortcutText(event);
    if (shortcut) {
      if (ignoreShortcut && shortcut.toUpperCase() === ignoreShortcut) return;
      recorder.recordShortcut(shortcut, now);
      return;
    }
    if (!specialKeys.has(event.key)) return;
    recorder.recordKey(event.key, keyModifiers(event), now);
    if (event.key === "Enter" || event.key === "Backspace" || event.key === "Delete") {
      recentSpecialKey = { key: event.key, at: now };
    }
  };
  const onBeforeInput = (event: InputEvent) => {
    if (!event.isTrusted || !editorEvent(event)) return;
    const now = performance.now();
    if (
      composing ||
      ((event.inputType === "insertCompositionText" || event.inputType === "insertFromComposition") &&
        now - compositionEndedAt < 150)
    ) {
      return;
    }
    if (now < suppressBeforeInputUntil) return;
    if (event.inputType === "deleteContentBackward" && recent("Backspace", now)) return;
    if (event.inputType === "deleteContentForward" && recent("Delete", now)) return;
    if (
      (event.inputType === "insertParagraph" || event.inputType === "insertLineBreak") &&
      recent("Enter", now)
    ) {
      return;
    }
    if (event.inputType.startsWith("insert") && event.data) {
      recorder.recordText(event.data, now);
    }
  };
  const onPaste = (event: ClipboardEvent) => {
    if (!event.isTrusted || !editorEvent(event)) return;
    const text = event.clipboardData?.getData("text/plain") ?? "";
    if (!text) return;
    suppressBeforeInputUntil = performance.now() + 100;
    recorder.recordText(text, performance.now());
  };
  const onCompositionStart = () => {
    composing = true;
  };
  const onCompositionEnd = (event: CompositionEvent) => {
    composing = false;
    compositionEndedAt = performance.now();
    if (event.isTrusted && event.data) recorder.recordText(event.data, compositionEndedAt);
  };

  document.addEventListener("keydown", onKeyDown, true);
  document.addEventListener("beforeinput", onBeforeInput, true);
  document.addEventListener("paste", onPaste, true);
  document.addEventListener("compositionstart", onCompositionStart, true);
  document.addEventListener("compositionend", onCompositionEnd, true);
  activeRecording = {
    sessionId: id,
    recorder,
    remove: () => {
      document.removeEventListener("keydown", onKeyDown, true);
      document.removeEventListener("beforeinput", onBeforeInput, true);
      document.removeEventListener("paste", onPaste, true);
      document.removeEventListener("compositionstart", onCompositionStart, true);
      document.removeEventListener("compositionend", onCompositionEnd, true);
    },
  };
  return {
    sessionId: id,
    startedAt: new Date().toISOString(),
    maxDurationMs: args.maxDurationMs ?? DEFAULT_MAX_DURATION_MS,
  };
}

function takeRecording(args: Record<string, unknown>): ActiveRecording {
  const active = activeRecording;
  if (!active) throw new Error("No input recording is active");
  if (args.sessionId !== active.sessionId) throw new Error("Input recording session does not match");
  activeRecording = null;
  active.remove();
  recentSpecialKey = null;
  composing = false;
  return active;
}

export function stopDevBridgeRecording(args: Record<string, unknown>): Record<string, unknown> {
  const active = takeRecording(args);
  return {
    sessionId: active.sessionId,
    ...active.recorder.finish(performance.now()),
  };
}

export function cancelDevBridgeRecording(args: Record<string, unknown>): Record<string, unknown> {
  const active = takeRecording(args);
  return { sessionId: active.sessionId, canceled: true };
}
