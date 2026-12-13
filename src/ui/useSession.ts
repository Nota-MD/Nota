








































import { useCallback, useEffect, useRef, useState } from "react";

import { api, type DocId, type Document, type StartupAction } from "@/bridge/ipc";
import type { Toast } from "@/ui/Toasts";







const autosaveDelayMs = 400;








const scrollAutosaveDelayMs = 500;

export interface SessionWiring {

  docs: readonly Document[];

  activeId: DocId | null;




  openPath: (path: string) => Promise<boolean>;









  newDocument: () => Promise<void>;

  connectToLastOpenDocument: () => Promise<boolean>;








  setWorkspace: (w: string | null) => void;
  toast: (message: string, level?: Toast["level"]) => void;
}

export interface SessionOutput {






  recent: readonly string[];













  restoreSession: (
    startupPath: string | null,
    startupAction: StartupAction,
  ) => Promise<void>;

  scrollForPath: (path: string | null | undefined) => number | undefined;

  recordScrollPosition: (path: string, ratio: number) => void;

  openRecent: (path: string) => Promise<void>;

  forgetRecent: (path: string) => Promise<void>;

  clearSession: () => Promise<void>;
}

export function useSession(wiring: SessionWiring): SessionOutput {



  const {
    docs,
    activeId,
    openPath,
    newDocument,
    connectToLastOpenDocument,
    setWorkspace,
    toast,
  } = wiring;

  const [recent, setRecent] = useState<readonly string[]>([]);









  const [scrollPositions, setScrollPositions] = useState<Record<string, number>>(
    {},
  );




  const readyToPersist = useRef(false);

  const pendingScrollWrites = useRef(new Map<string, number>());
  const scrollFlushTimer = useRef<number | null>(null);


  const openDocuments = useCallback((): [string[], string | null] => {
    const paths = docs.map((doc) => doc.path).filter((path): path is string => !!path);
    const activePath = docs.find((doc) => doc.id === activeId)?.path ?? null;
    return [paths, activePath];
  }, [docs, activeId]);

  const restoreSession = useCallback(
    async (startupPath: string | null, startupAction: StartupAction) => {
      let restoredDocument = false;
      try {



        if (!startupPath && startupAction === "new-file") {
          restoredDocument = await connectToLastOpenDocument();
          if (!restoredDocument) {
            await newDocument();
            restoredDocument = true;
          }
        }

        const session = await api.session.get();
        setRecent(session.recent);
        setScrollPositions(session.scroll);


        //




        //




        //


        if (startupAction === "last-session" && session.workspace) {


          void api.workspace
            .open(session.workspace)
            .then(setWorkspace)
            .catch((e) => {
              console.warn("[nota] The previous workspace cannot be opened; skipping restore:", e);
            });
        }


        //




        if (!startupPath && startupAction !== "new-file") {



          const remainingPaths = session.open.filter(
            (path) => path !== session.active,
          );
          for (const path of remainingPaths) {
            if (await openPath(path)) restoredDocument = true;
          }
          if (session.active && (await openPath(session.active))) {
            restoredDocument = true;
          }




          if (session.open.length) {
            setRecent((await api.session.get()).recent);
          }
        }


        //






        //


        //



        if (
          !startupPath &&
          !restoredDocument &&
          !(await connectToLastOpenDocument())
        ) {
          await newDocument();
        }
      } catch (e) {


        console.warn("[nota] Could not read the session:", e);
        if (!startupPath && !restoredDocument) {
          const hasDocument = await connectToLastOpenDocument().catch(() => false);
          if (!hasDocument) await newDocument();
        }
      } finally {


        readyToPersist.current = true;
      }
    },
    [openPath, newDocument, setWorkspace, connectToLastOpenDocument],
  );


  //




  const openPathKey = docs
    .map((doc) => doc.path)
    .filter((path): path is string => !!path)
    .join("\n");
  const activePath = docs.find((doc) => doc.id === activeId)?.path ?? null;

  useEffect(() => {
    if (!readyToPersist.current) return;
    const timer = window.setTimeout(() => {



      const paths = openPathKey ? openPathKey.split("\n") : [];
      void api.session.setOpen(paths, activePath).catch((error) => {
        console.warn("[nota] Could not save the session:", error);
      });
    }, autosaveDelayMs);
    return () => window.clearTimeout(timer);
  }, [openPathKey, activePath]);



  const recordScrollPosition = useCallback((path: string, ratio: number) => {
    if (!readyToPersist.current) return;
    pendingScrollWrites.current.set(path, ratio);



    if (scrollFlushTimer.current !== null) return;
    scrollFlushTimer.current = window.setTimeout(() => {
      scrollFlushTimer.current = null;
      const pendingBatch = new Map(pendingScrollWrites.current);
      pendingScrollWrites.current.clear();
      if (pendingBatch.size === 0) return;


      setScrollPositions((current) => ({
        ...current,
        ...Object.fromEntries(pendingBatch),
      }));
      for (const [pendingPath, pendingRatio] of pendingBatch) {
        void api.session.setScroll(pendingPath, pendingRatio).catch((error) => {
          console.warn("[nota] Could not save the scroll position:", error);
        });
      }
    }, scrollAutosaveDelayMs);
  }, []);

  const scrollForPath = useCallback(
    (path: string | null | undefined) =>
      path ? scrollPositions[path] : undefined,
    [scrollPositions],
  );



  const forgetRecent = useCallback(async (path: string) => {
    setRecent((items) => items.filter((item) => item !== path));
    try {
      await api.session.forgetRecent(path);
    } catch (error) {
      console.warn("[nota] Could not clear recent items:", error);
    }
  }, []);
  const openRecent = useCallback(
    async (path: string) => {



      if (await openPath(path)) return;
      await forgetRecent(path);
    },
    [openPath, forgetRecent],
  );

  const clearSession = useCallback(async () => {

    setRecent([]);
    setScrollPositions({});
    try {
      await api.session.clear();




      const [paths, currentPath] = openDocuments();
      if (paths.length) await api.session.setOpen(paths, currentPath);
    } catch (error) {
      toast(String(error), "error");
    }
  }, [openDocuments, toast]);

  return {
    recent,
    restoreSession,
    scrollForPath,
    recordScrollPosition,
    openRecent,
    forgetRecent,
    clearSession,
  };
}


export function fileName(path: string): string {
  const segments = path.split(/[/\\]/).filter(Boolean);
  return segments[segments.length - 1] ?? path;
}


export function parentDirectoryName(path: string): string {
  const segments = path.split(/[/\\]/).filter(Boolean);
  return segments.length >= 2 ? segments[segments.length - 2]! : "";
}
export function recentItemName(path: string): string {
  const parent = parentDirectoryName(path);
  return parent ? `${fileName(path)} — ${parent}` : fileName(path);
}
