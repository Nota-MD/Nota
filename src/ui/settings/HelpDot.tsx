import {
  useCallback,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type ReactNode,
} from "react";
import { createPortal } from "react-dom";

import { useT } from "@/i18n";

export function HelpDot({ text }: { text: ReactNode }) {
  const t = useT();
  const id = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLSpanElement>(null);
  const closeTimer = useRef<number | null>(null);
  const [open, setOpen] = useState(false);
  const [popupPlace, setPopupPlace] = useState<CSSProperties | null>(null);

  const cancelClose = useCallback(() => {
    if (closeTimer.current !== null) {
      window.clearTimeout(closeTimer.current);
      closeTimer.current = null;
    }
  }, []);

  const show = useCallback(() => {
    cancelClose();
    setOpen(true);
  }, [cancelClose]);

  const closeSoon = useCallback(() => {
    cancelClose();
    closeTimer.current = window.setTimeout(() => {
      closeTimer.current = null;
      setOpen(false);
    }, 120);
  }, [cancelClose]);

  useLayoutEffect(() => {
    if (!open) {
      setPopupPlace(null);
      return undefined;
    }

    const placePopup = () => {
      const trigger = triggerRef.current;
      const popup = popupRef.current;
      if (!trigger || !popup) return;
      const triggerBox = trigger.getBoundingClientRect();
      const popupBox = popup.getBoundingClientRect();
      const viewportGap = 8;
      const triggerGap = 6;
      const rightLeft = triggerBox.right + triggerGap;
      const preferredLeft =
        rightLeft + popupBox.width <= window.innerWidth - viewportGap
          ? rightLeft
          : triggerBox.left - popupBox.width - triggerGap;
      const left = Math.min(
        Math.max(viewportGap, preferredLeft),
        Math.max(viewportGap, window.innerWidth - popupBox.width - viewportGap),
      );
      const belowTop = triggerBox.bottom + triggerGap;
      const preferredTop =
        belowTop + popupBox.height <= window.innerHeight - viewportGap
          ? belowTop
          : triggerBox.top - popupBox.height - triggerGap;
      const top = Math.min(
        Math.max(viewportGap, preferredTop),
        Math.max(viewportGap, window.innerHeight - popupBox.height - viewportGap),
      );
      setPopupPlace({ left, top });
    };

    placePopup();
    window.addEventListener("resize", placePopup);
    document.addEventListener("scroll", placePopup, true);
    return () => {
      window.removeEventListener("resize", placePopup);
      document.removeEventListener("scroll", placePopup, true);
      cancelClose();
    };
  }, [cancelClose, open]);

  return (
    <span className="stg-help" onMouseEnter={show} onMouseLeave={closeSoon}>
      <button
        ref={triggerRef}
        type="button"
        className="stg-help-dot"
        aria-describedby={open ? id : undefined}
        aria-label={t("Description")}
        onFocus={show}
        onBlur={closeSoon}
        onClick={() => (open ? closeSoon() : show())}
        onKeyDown={(event) => {
          if (event.key === "Escape") {
            cancelClose();
            setOpen(false);
          }
        }}
      >
        ?
      </button>
      {open &&
        createPortal(
          <span
            ref={popupRef}
            id={id}
            role="tooltip"
            className="stg-help-pop"
            style={{ ...popupPlace, visibility: popupPlace ? "visible" : "hidden" }}
            onMouseEnter={show}
            onMouseLeave={closeSoon}
          >
            {text}
          </span>,
          document.body,
        )}
    </span>
  );
}
