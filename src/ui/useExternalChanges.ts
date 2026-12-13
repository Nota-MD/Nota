







































import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import {
  api,
  events,
  on,
  type DiffLine,
  type DocId,
  type Document,
  type FileChangedPayload,
} from "@/bridge/ipc";
import type { EditorPaneHandle } from "@/ui/EditorPane";
import type { Toast } from "@/ui/Toasts";



export interface ExternalChange {
  id: DocId;

  path: string;

  hash: string;

  title: string;
}


export interface ExternalDiffComparison {
  id: DocId;
  title: string;
  /** Raw file contents currently on disk; the editor renders this as the target preview. */
  diskText: string;

  lines: DiffLine[];
}

interface ExternalChangesWiring {

  docs: readonly Document[];

  activeIdRef: { current: DocId | null };
  editorRef: { current: EditorPaneHandle | null };

  reloadDoc: (id: DocId) => Promise<boolean>;
  toast: (message: string, level?: Toast["level"]) => void;
}

export interface ExternalChangesOutput {

  changes: ExternalChange[];

  ignoreChange: (id: DocId) => void;

  reloadFromDisk: (id: DocId) => Promise<void>;

  inspectExternalChange: (id: DocId) => Promise<ExternalDiffComparison | null>;

  comparison: ExternalDiffComparison | null;

  closeComparison: () => void;
}

export function useExternalChanges(
  wiring: ExternalChangesWiring,
): ExternalChangesOutput {


  const { docs, activeIdRef, editorRef, reloadDoc, toast } = wiring;

  const [changes, setChanges] = useState<ExternalChange[]>([]);
  const [comparison, setComparison] = useState<ExternalDiffComparison | null>(
    null,
  );






  const docsRef = useRef(docs);
  docsRef.current = docs;


  //




  const watchedPathKey = useMemo(
    () => docs.map((doc) => `${doc.id}:${doc.path ?? ""}`).join("|"),
    [docs],
  );

  useEffect(() => {
    const watches = docs
      .filter((doc): doc is Document & { path: string } => !!doc.path)
      .map((doc) => ({ id: doc.id, path: doc.path }));



    void api.watch.sync(watches).catch((error) => {
      console.warn("[nota] Could not sync the external-change watch list:", error);
    });
  }, [watchedPathKey]); // eslint-disable-line react-hooks/exhaustive-deps


  useEffect(() => {
    let unsubscribe: (() => void) | null = null;
    let active = true;

    void on<FileChangedPayload>(events.fileChanged, ({ id, path, hash }) => {


      setChanges((oldValue) => {
        const matchingChange = oldValue.find((change) => change.id === id);

        if (matchingChange?.hash === hash) return oldValue;
        const document = docsRef.current.find((d) => d.id === id);
        const newChange: ExternalChange = {
          id,
          path,
          hash,



          title: document?.title ?? path.split("/").pop() ?? path,
        };
        return matchingChange
          ? oldValue.map((change) => (change.id === id ? newChange : change))
          : [...oldValue, newChange];
      });
    }).then((unlisten) => {
      if (active) unsubscribe = unlisten;
      else unlisten();
    });

    return () => {
      active = false;
      unsubscribe?.();
    };
  }, []);



  const ignoreChange = useCallback((id: DocId) => {
    setChanges((oldValue) => oldValue.filter((change) => change.id !== id));
  }, []);

  const reloadFromDisk = useCallback(
    async (id: DocId) => {



      const reloaded = await reloadDoc(id);
      if (!reloaded) return;
      setChanges((oldValue) => oldValue.filter((change) => change.id !== id));


      setComparison((oldValue) => (oldValue?.id === id ? null : oldValue));
    },
    [reloadDoc],
  );

  const inspectExternalChange = useCallback(
    async (id: DocId): Promise<ExternalDiffComparison | null> => {
      try {


        //




        const handHead =
          id === activeIdRef.current
            ? editorRef.current?.getMarkdown()
            : undefined;
        const currentText =
          handHead ??
          docsRef.current.find((document) => document.id === id)?.text ??
          "";
        const disk = await api.doc.diskText(id);
        const lines = await api.diff.texts(currentText, disk);
        const title =
          docsRef.current.find((document) => document.id === id)?.title ?? "";
        const nextComparison: ExternalDiffComparison = {
          id,
          title,
          diskText: disk,
          lines,
        };
        setComparison(nextComparison);
        return nextComparison;
      } catch (e) {
        toast(String(e), "error");
        return null;
      }
    },
    [activeIdRef, editorRef, toast],
  );

  const closeComparison = useCallback(() => setComparison(null), []);

  return {
    changes,
    ignoreChange,
    reloadFromDisk,
    inspectExternalChange,
    comparison,
    closeComparison,
  };
}
