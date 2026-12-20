import { useEffect, useRef } from "react";

import { api, events, on, type Document, type DocId } from "@/bridge/ipc";
import { t } from "@/i18n";
import type { Toast } from "@/ui/Toasts";
import type { Dialogs } from "@/ui/useDialogs";

export function useQuitGuard(w: {
  docs: readonly Document[];
  syncActive: () => Promise<Document[]>;
  saveDoc: (id: DocId) => Promise<boolean>;
  toast: (message: string, level?: Toast["level"]) => void;
  askConfirm: Dialogs["askConfirm"];
}): void {
  const latest = useRef(w);
  latest.current = w;

  useEffect(() => {
    const unsubscribeFunctions: Array<() => void> = [];
    let uninstallDone = false;
    let running = false;

    const confirmUnsaved = async (action: "quit" | "update"): Promise<boolean> => {
      const { syncActive, saveDoc, toast, askConfirm } = latest.current;
      let docs: readonly Document[];
      try {
        docs = await syncActive();
      } catch (error) {
        toast(t("Could not check unsaved changes: {0}", String(error)), "error");
        return false;
      }
      const dirty = docs.filter((document) => document.dirty);
      if (!dirty.length) return true;

      const updating = action === "update";
      const answer = await askConfirm({
        title: t("Has unsaved changes"),
        message: updating
          ? t("Still unsaved: {0}. Save before restarting to install the update?", nameSingle(dirty))
          : t("Still unsaved: {0}. Save before quitting?", nameSingle(dirty)),
        extraLabel: updating ? t("Save All and Restart") : t("Save All and Quit"),
        confirmLabel: updating ? t("Discard and Restart") : t("Discard and Quit"),
        danger: true,
      });
      if (answer === "cancel") return false;
      if (answer === "extra") {
        for (const document of dirty) {
          if (!(await saveDoc(document.id))) {
            toast(
              t("Could not save “{0}”, so Nota is staying open", document.title),
              "error",
            );
            return false;
          }
        }
      } else {
        for (const document of dirty) {
          await api.draft.discardDocument(document.id).catch(() => undefined);
        }
      }
      return true;
    };

    const runExclusive = (task: () => Promise<void>) => {
      if (running) return;
      running = true;
      void task().finally(() => {
        running = false;
      });
    };

    const listen = (event: string, task: () => Promise<void>) => {
      void on(event, () => runExclusive(task)).then((stop) => {
        if (uninstallDone) stop();
        else unsubscribeFunctions.push(stop);
      });
    };

    listen(events.quitRequested, async () => {
      if (await confirmUnsaved("quit")) await api.window.quit();
    });

    listen(events.updateInstallRequested, async () => {
      if (!(await confirmUnsaved("update"))) {
        window.dispatchEvent(new CustomEvent(events.updateInstallState, {
          detail: { ok: false, message: t("Update canceled.") },
        }));
        return;
      }
      const { toast } = latest.current;
      toast(t("Downloading the update. The editor will restart when it is ready."), "info");
      try {
        const installed = await api.update.install();
        window.dispatchEvent(new CustomEvent(events.updateInstallState, {
          detail: { ok: true, message: installed.message },
        }));
        if (installed.restartRequired) {
          await api.window.quit();
        } else {
          toast(installed.message, "success");
        }
      } catch (error) {
        window.dispatchEvent(new CustomEvent(events.updateInstallState, {
          detail: { ok: false, message: String(error) },
        }));
        toast(t("Update failed: {0}", String(error)), "error");
      }
    });

    return () => {
      uninstallDone = true;
      for (const stop of unsubscribeFunctions) stop();
    };
  }, []);
}

function nameSingle(dirty: readonly Document[]): string {
  const names = dirty.map((document) => t("\"{0}\"", document.title));
  if (names.length <= 3) return names.join(", ");
  return t("{0} and {1} more", names.slice(0, 3).join(", "), names.length - 3);
}
