import { useCallback, useRef, useState } from "react";

import type { DocId } from "@/bridge/ipc";
import type { Counts } from "@/ui/outline";

interface LiveTextCounts {
  docId: DocId;
  counts: Counts;
}

export function useLiveTextCounts(activeId: DocId | null) {
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const [snapshot, setSnapshot] = useState<LiveTextCounts | null>(null);
  const report = useCallback((docId: DocId, counts: Counts) => {
    if (activeIdRef.current === docId) setSnapshot({ docId, counts });
  }, []);
  return {
    counts: snapshot && snapshot.docId === activeId ? snapshot.counts : null,
    report,
  };
}
