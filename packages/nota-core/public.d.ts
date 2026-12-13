export declare const NOTA_CORE_VERSION: string;

export {
  createEditor,
  createEditor as createNotaCore,
} from "./types/src/editor/create";

export type {
  CommandPayload,
  CreateOptions,
  EditorCommand,
  EditorHandle,
  SelectionContent,
} from "./types/src/editor/create-types";

export type {
  NotaCoreDebugDetail,
  NotaCoreDebugScope,
  NotaCoreHost,
} from "./types/src/editor/core-host";
