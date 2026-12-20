import { useCallback, useEffect, useRef, type RefObject } from "react";

import { api, events, on } from "@/bridge/ipc";
import {
  exportHtml,
  type exportPageLayout,
} from "@nota-md/core/editor/export";
import {
  createDevBridgeInputHost,
  playDevBridgeActions,
} from "@/ui/devBridgeInput";
import {
  cancelDevBridgeRecording,
  startDevBridgeRecording,
  stopDevBridgeRecording,
} from "@/ui/devBridgeRecording";
import type { EditorPaneHandle } from "@/ui/EditorPane";

interface BridgeCommand {
  requestId: string;
  command: string;
  args: Record<string, unknown>;
}

export interface DevBridgeHostOptions {
  renderPreview: (args: Record<string, unknown>) => Promise<string>;
  playInput?: (args: Record<string, unknown>) => Promise<Record<string, unknown>>;
  startRecording?: (args: Record<string, unknown>) => Record<string, unknown>;
  stopRecording?: (args: Record<string, unknown>) => Record<string, unknown>;
  cancelRecording?: (args: Record<string, unknown>) => Record<string, unknown>;
}

export function useDevBridgeHost({
  renderPreview,
  playInput,
  startRecording,
  stopRecording,
  cancelRecording,
}: DevBridgeHostOptions) {
  const renderPreviewRef = useRef(renderPreview);
  const playInputRef = useRef(playInput);
  const startRecordingRef = useRef(startRecording);
  const stopRecordingRef = useRef(stopRecording);
  const cancelRecordingRef = useRef(cancelRecording);
  useEffect(() => {
    renderPreviewRef.current = renderPreview;
    playInputRef.current = playInput;
    startRecordingRef.current = startRecording;
    stopRecordingRef.current = stopRecording;
    cancelRecordingRef.current = cancelRecording;
  }, [cancelRecording, playInput, renderPreview, startRecording, stopRecording]);

  useEffect(() => {
    let active = true;
    let dispose: (() => void) | null = null;

    const handle = async ({ requestId, command, args }: BridgeCommand) => {
      try {
        const result =
          command === "nota_host_preview_render"
            ? await renderPreviewRef.current(args)
            : command === "nota_host_input_play"
              ? await playInputRef.current?.(args) ??
                Promise.reject(new Error("Input playback is not available in this window"))
            : command === "nota_host_input_record_start"
              ? startRecordingRef.current?.(args) ??
                Promise.reject(new Error("Input recording is not available in this window"))
            : command === "nota_host_input_record_stop"
              ? stopRecordingRef.current?.(args) ??
                Promise.reject(new Error("Input recording is not available in this window"))
            : command === "nota_host_input_record_cancel"
              ? cancelRecordingRef.current?.(args) ??
                Promise.reject(new Error("Input recording is not available in this window"))
            : await api.devBridge.execute(command, args);
        if (active) {
          await api.devBridge.respond(requestId, result, null).catch(() => false);
        }
      } catch (reason) {
        if (active) {
          await api.devBridge
            .respond(
              requestId,
              null,
              reason instanceof Error ? reason.message : String(reason),
            )
            .catch(() => false);
        }
      }
    };

    void on<BridgeCommand>(events.devBridgeCommand, (payload) => {
      void handle(payload);
    }).then((unlisten) => {
      if (active) dispose = unlisten;
      else unlisten();
    });

    return () => {
      active = false;
      dispose?.();
    };
  }, []);
}

export function useDevBridgePreview({
  markdown,
  themeId,
  title,
  editorRef,
  pageLayout,
}: {
  markdown: () => string | undefined;
  themeId: string;
  title: string;
  editorRef: RefObject<EditorPaneHandle | null>;
  pageLayout: exportPageLayout;
}) {
  const inputAbortRef = useRef<AbortController | null>(null);
  const renderPreview = useCallback(
    async (args: Record<string, unknown>) => {
      const source = typeof args.markdown === "string" ? args.markdown : markdown();
      if (source === undefined) throw new Error("No active editor is available");
      const themeCss =
        typeof args.themeCss === "string"
          ? args.themeCss
          : themeId
            ? await api.theme.css(themeId)
            : undefined;
      return exportHtml(source, {
        styled: true,
        themeCss,
        includeHtmlPreviews: true,
        pageLayout,
        title: typeof args.title === "string" ? args.title : title,
      });
    },
    [markdown, pageLayout, themeId, title],
  );
  const playInput = useCallback(
    async (args: Record<string, unknown>) => {
      inputAbortRef.current?.abort();
      const controller = new AbortController();
      inputAbortRef.current = controller;
      try {
        return await playDevBridgeActions(
          args,
          createDevBridgeInputHost(editorRef),
          controller.signal,
        );
      } finally {
        if (inputAbortRef.current === controller) inputAbortRef.current = null;
      }
    },
    [editorRef],
  );
  const startRecording = useCallback(
    (args: Record<string, unknown>) =>
      startDevBridgeRecording(createDevBridgeInputHost(editorRef), args),
    [editorRef],
  );
  const stopRecording = useCallback(
    (args: Record<string, unknown>) => stopDevBridgeRecording(args),
    [],
  );
  const cancelRecording = useCallback(
    (args: Record<string, unknown>) => cancelDevBridgeRecording(args),
    [],
  );
  useDevBridgeHost({
    renderPreview,
    playInput,
    startRecording,
    stopRecording,
    cancelRecording,
  });
}
