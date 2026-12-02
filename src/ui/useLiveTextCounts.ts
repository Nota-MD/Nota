import { useCallback, useEffect, useRef, useState } from "react";

import type { DocId } from "@/bridge/ipc";
import { countText, type Counts } from "@/ui/outline";

interface LiveTextCounts {
  docId: DocId;
  counts: Counts;
}

export function useLiveTextCounts(
  activeId: DocId | null,
  readMarkdown: () => string | null,
  readingSpeed: number,
) {
  const activeIdRef = useRef(activeId);
  activeIdRef.current = activeId;
  const readRef = useRef(readMarkdown);
  readRef.current = readMarkdown;
  const readingSpeedRef = useRef(readingSpeed);
  readingSpeedRef.current = readingSpeed;
  const [snapshot, setSnapshot] = useState<LiveTextCounts | null>(null);
  const report = useCallback((docId: DocId, counts: Counts) => {
    if (activeIdRef.current !== docId) return;
    setSnapshot((previous) =>
      previous?.docId === docId &&
      previous.counts.characters === counts.characters &&
      previous.counts.words === counts.words &&
      previous.counts.lines === counts.lines &&
      previous.counts.readingMinutes === counts.readingMinutes
        ? previous
        : { docId, counts },
    );
  }, []);
  useEffect(() => {
    if (activeId === null) return;
    const update = () => {
      const markdown = readRef.current();
      if (markdown !== null) {
        report(activeId, countText(markdown, readingSpeedRef.current));
      }
    };
    update();
    const timer = window.setInterval(update, 500);
    return () => window.clearInterval(timer);
  }, [activeId, report]);
  return {
    counts: snapshot && snapshot.docId === activeId ? snapshot.counts : null,
    report,
  };
}
