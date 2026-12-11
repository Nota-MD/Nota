



















import type { ViewMode } from "@/bridge/ipc";
















export const VIEW_MODE_LABELS: Record<ViewMode, string> = {
  wysiwyg: "WYSIWYG",
  source: "Source Mode",
};


export const VIEW_MODE_ORDER: ViewMode[] = ["wysiwyg", "source"];
