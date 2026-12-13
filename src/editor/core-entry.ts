import "katex/dist/katex.min.css";
import "@/styles/theme.css";
import "@/styles/editor.css";
import "@/styles/editor-inline.css";
import "@/styles/editor-blocks.css";
import "@/styles/code-block.css";
import "@/styles/marks.css";
import "@/styles/diagram.css";
import "@/styles/math.css";
import "@/styles/video.css";
import "@/styles/github-alert.css";

declare const __NOTA_CORE_VERSION__: string;

export const NOTA_CORE_VERSION =
  typeof __NOTA_CORE_VERSION__ === "string"
    ? __NOTA_CORE_VERSION__
    : "development";

export { createEditor, createEditor as createNotaCore } from "./create";
export type {
  CommandPayload,
  CreateOptions,
  EditorCommand,
  EditorHandle,
  SelectionContent,
} from "./create-types";
export type {
  NotaCoreDebugDetail,
  NotaCoreDebugScope,
  NotaCoreHost,
} from "./core-host";
