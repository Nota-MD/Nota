import { useCallback, useEffect, useState } from "react";

import { api, events, on, type DocThemeInfo } from "@/bridge/ipc";
import { BUILTIN_DOC_THEMES } from "@/ui/useStartup";


export function useDocThemeInventory() {
  const [themes, setThemes] = useState<DocThemeInfo[]>(BUILTIN_DOC_THEMES);
  const refresh = useCallback(() => {
    void api.theme
      .list()
      .then((list) => setThemes(list.length > 0 ? list : BUILTIN_DOC_THEMES))
      .catch(() => setThemes(BUILTIN_DOC_THEMES));
  }, []);
  useEffect(() => {
    refresh();
  }, [refresh]);
  useEffect(() => {
    let dispose: (() => void) | null = null;
    void on(events.themesChanged, () => {
      refresh();
    }).then((unlisten) => {
      dispose = unlisten;
    });
    return () => {
      dispose?.();
    };
  }, [refresh]);
  return { themes, setThemes, refresh };
}
