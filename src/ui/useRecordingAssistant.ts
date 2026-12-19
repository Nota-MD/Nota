import { useCallback, useEffect, useRef, useState, type RefObject } from "react";

import { api } from "@/bridge/ipc";
import { useT } from "@/i18n";
import { IS_MAC, parseAccel } from "@/ui/accel";
import { walkMenuItems, type MenuSpec } from "@/ui/commands";
import { createDevBridgeInputHost } from "@/ui/devBridgeInput";
import {
  cancelDevBridgeRecording,
  startDevBridgeRecording,
  stopDevBridgeRecording,
  type RecordedInputScript,
} from "@/ui/devBridgeRecording";
import { saveFile } from "@/ui/file-picker";
import type { EditorPaneHandle } from "@/ui/EditorPane";
import type { Toast } from "@/ui/Toasts";

function menuAccel(menus: readonly MenuSpec[], id: string): string {
  let accel = "";
  walkMenuItems(menus, (item) => {
    if (item.id === id) accel = item.accel ?? "";
  });
  return accel;
}

function shortcutFromAccel(text: string): string {
  const accel = parseAccel(text);
  if (!accel) return text;
  const named: Record<string, string> = {
    arrowup: "ArrowUp",
    arrowdown: "ArrowDown",
    arrowleft: "ArrowLeft",
    arrowright: "ArrowRight",
    escape: "Escape",
    enter: "Enter",
    tab: "Tab",
    backspace: "Backspace",
    delete: "Delete",
    home: "Home",
    end: "End",
    pageup: "PageUp",
    pagedown: "PageDown",
  };
  const key =
    accel.key === " "
      ? "Space"
      : accel.key.length === 1
        ? accel.key.toUpperCase()
        : named[accel.key] ??
          (/^f\d+$/.test(accel.key) ? accel.key.toUpperCase() : accel.key);
  return [
    !IS_MAC && accel.ctrl ? "Ctrl" : "",
    accel.shift ? "Shift" : "",
    accel.alt ? "Alt" : "",
    IS_MAC && accel.ctrl ? "Meta" : "",
    key,
  ]
    .filter(Boolean)
    .join("+");
}

function recordingFile(script: RecordedInputScript): string {
  const stamp = script.recordedAt
    .replace(/[-:]/g, "")
    .replace(/\.\d+Z$/, "Z")
    .replace("T", "-");
  return `nota-input-recording-${stamp}.json`;
}

function scriptFromResult(result: Record<string, unknown>): RecordedInputScript {
  return {
    actions: Array.isArray(result.actions)
      ? (result.actions as RecordedInputScript["actions"])
      : [],
    recordedAt: typeof result.recordedAt === "string" ? result.recordedAt : new Date().toISOString(),
    durationMs: typeof result.durationMs === "number" ? result.durationMs : 0,
    platform: typeof result.platform === "string" ? result.platform : "",
    truncated: result.truncated === true,
  };
}

export interface RecordingAssistantApi {
  enabled: boolean;
  active: boolean;
  available: boolean;
  toggle: () => void;
  exportLast: () => Promise<boolean>;
}

export function useRecordingAssistant({
  enabled,
  editorRef,
  menu,
  toast,
}: {
  enabled: boolean;
  editorRef: RefObject<EditorPaneHandle | null>;
  menu: readonly MenuSpec[];
  toast: (message: string, level?: Toast["level"]) => void;
}): RecordingAssistantApi {
  const t = useT();
  const [activeSession, setActiveSession] = useState<string | null>(null);
  const [lastRecording, setLastRecording] = useState<RecordedInputScript | null>(null);
  const activeRef = useRef<string | null>(null);

  const save = useCallback(
    async (script: RecordedInputScript): Promise<boolean> => {
      try {
        const path = await saveFile({
          title: t("Export input recording"),
          defaultPath: recordingFile(script),
          filters: [{ name: "JSON", extensions: ["json"] }],
        });
        if (!path) return false;
        await api.export.write(path, `${JSON.stringify(script, null, 2)}\n`);
        toast(t("Input recording saved to {0}", path), "success");
        return true;
      } catch (error) {
        toast(t("Could not save input recording: {0}", String(error)), "error");
        return false;
      }
    },
    [t, toast],
  );

  const toggle = useCallback(() => {
    if (!enabled) return;
    const current = activeRef.current;
    if (current) {
      activeRef.current = null;
      setActiveSession(null);
      try {
        const script = scriptFromResult(
          stopDevBridgeRecording({ sessionId: current }),
        );
        setLastRecording(script);
        toast(t("Input recording stopped."), "info");
        void save(script);
      } catch (error) {
        toast(t("Could not stop input recording: {0}", String(error)), "error");
      }
      return;
    }
    try {
      const started = startDevBridgeRecording(createDevBridgeInputHost(editorRef), {
        ignoreShortcut: shortcutFromAccel(menuAccel(menu, "view.recordInput")),
      });
      const session = String(started.sessionId ?? "");
      if (!session) throw new Error("No recording session was created");
      activeRef.current = session;
      setActiveSession(session);
      setLastRecording(null);
      toast(
        t("Input recording started. Use the same command to stop."),
        "info",
      );
    } catch (error) {
      toast(t("Could not start input recording: {0}", String(error)), "error");
    }
  }, [editorRef, enabled, menu, save, t, toast]);

  const exportLast = useCallback(async (): Promise<boolean> => {
    if (!lastRecording) {
      toast(t("No input recording is available to export."), "warn");
      return false;
    }
    return save(lastRecording);
  }, [lastRecording, save, t, toast]);

  useEffect(() => {
    if (enabled) return;
    const current = activeRef.current;
    if (!current) return;
    activeRef.current = null;
    setActiveSession(null);
    try {
      cancelDevBridgeRecording({ sessionId: current });
    } catch {
      // The recorder may already have stopped in another window.
    }
  }, [enabled]);

  useEffect(
    () => () => {
      const current = activeRef.current;
      if (!current) return;
      activeRef.current = null;
      try {
        cancelDevBridgeRecording({ sessionId: current });
      } catch {
        // The recording is already gone.
      }
    },
    [],
  );

  return {
    enabled,
    active: activeSession !== null,
    available: lastRecording !== null,
    toggle,
    exportLast,
  };
}
