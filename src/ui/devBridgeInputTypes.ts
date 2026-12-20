import type { CommandPayload, EditorCommand } from "@nota-md/core/editor/create";

export interface DevBridgeInputHost {
  focus: () => void;
  insertAtCursorPlace: (text: string) => boolean;
  runCommand: (name: EditorCommand, payload?: CommandPayload) => boolean;
}
