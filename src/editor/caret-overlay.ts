export interface CaretBox {
  left: number;
  top: number;
  height: number;
}

export interface CaretClip {
  top: number;
  bottom: number;
}

export interface CaretOverlayHandle {
  show(box: CaretBox, animate?: boolean, clip?: CaretClip): void;
  hide(): void;
  hideNow(): void;
  destroy(): void;
}

const cursorClass = "nota-blink-caret";
const showClass = "nota-blink-caret-on";
const dimClass = "nota-blink-caret-dim";
const jumpClass = "nota-blink-caret-jump";
const blinkHalfPeriodMs = 530;
const hideDelayMs = 60;
const motionDurationMs = 190;
const maximumMotionDistance = 640;

function cubicBezierEase(progress: number): number {
  const x1 = 0.16;
  const y1 = 1;
  const x2 = 0.3;
  const y2 = 1;
  const coordinate = (time: number, first: number, second: number) => {
    const inverse = 1 - time;
    return (
      3 * inverse * inverse * time * first +
      3 * inverse * time * time * second +
      time * time * time
    );
  };

  let low = 0;
  let high = 1;
  let time = progress;
  for (let iteration = 0; iteration < 10; iteration += 1) {
    const x = coordinate(time, x1, x2);
    if (x < progress) low = time;
    else high = time;
    time = (low + high) / 2;
  }
  return coordinate(time, y1, y2);
}

class CaretOverlay {
  private cursor: HTMLSpanElement | null = null;
  private token: object | null = null;
  private box: CaretBox | null = null;
  private clip: CaretClip | null = null;
  private hideTimer = 0;
  private blinkTimer = 0;
  private motionFrame = 0;
  private motionSequence = 0;

  acquire(): CaretOverlayHandle {
    const token = {};
    return {
      show: (box, animate = true, clip) => this.show(token, box, animate, clip),
      hide: () => this.hide(token),
      hideNow: () => this.hideNow(token),
      destroy: () => this.destroy(token),
    };
  }

  private ensureCursor(): HTMLSpanElement {
    if (this.cursor?.isConnected) return this.cursor;
    const cursor = document.createElement("span");
    cursor.className = cursorClass;
    cursor.setAttribute("aria-hidden", "true");
    document.body.append(cursor);
    this.cursor = cursor;
    return cursor;
  }

  private show(
    token: object,
    box: CaretBox,
    animate: boolean,
    clip?: CaretClip,
  ): void {
    if (this.hideTimer) window.clearTimeout(this.hideTimer);
    this.hideTimer = 0;
    const ownerChanged = this.token !== null && this.token !== token;
    const lineChanged =
      this.box !== null && Math.abs(box.top - this.box.top) > 1;
    const cursor = this.ensureCursor();
    const wasShown = cursor.classList.contains(showClass);
    const previous = wasShown
      ? cursor.getBoundingClientRect()
      : null;
    const sameBox =
      this.box !== null &&
      Math.abs(box.left - this.box.left) <= 1 &&
      Math.abs(box.top - this.box.top) <= 1 &&
      Math.abs(box.height - this.box.height) <= 1;
    this.cancelMotion(cursor);
    this.token = token;
    this.clip = clip ? { ...clip } : null;

    const motionDistance = previous
      ? Math.hypot(box.left - previous.left, box.top - previous.top)
      : 0;
    if (!animate || (ownerChanged && !previous) || motionDistance > maximumMotionDistance) {
      this.jumpTo(cursor, box);
    } else if ((ownerChanged || lineChanged) && previous) {
      this.animateStraightPath(cursor, previous, box);
    } else {
      this.setPosition(cursor, box);
    }
    this.box = { ...box };
    cursor.classList.add(showClass);
    // Position refreshes happen for focus, resize and decoration updates. They
    // must not cancel an opacity fade already in progress.
    if (!wasShown || !sameBox || ownerChanged) this.restartBlink(cursor);
  }

  private hide(token: object): void {
    if (this.token !== token) return;
    this.cancelMotion(this.cursor);
    if (this.hideTimer) window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      this.hideTimer = 0;
      this.hideNow(token);
    }, hideDelayMs);
  }

  private hideNow(token: object): void {
    if (this.token !== token || !this.cursor) return;
    if (this.hideTimer) window.clearTimeout(this.hideTimer);
    this.hideTimer = 0;
    this.cancelMotion(this.cursor);
    this.cursor.classList.remove(showClass);
    this.cursor.style.clipPath = "";
    this.box = null;
    this.clip = null;
    this.stopBlink();
  }

  private destroy(token: object): void {
    if (this.token !== token) return;
    this.token = null;
    if (this.hideTimer) window.clearTimeout(this.hideTimer);
    this.hideTimer = 0;
    this.cancelMotion(this.cursor);
    this.box = null;
    this.clip = null;
    this.cursor?.classList.remove(showClass);
    this.cursor?.classList.remove(jumpClass);
    if (this.cursor) this.cursor.style.clipPath = "";
    this.stopBlink();
  }

  private rootZoom(): number {
    const value = Number.parseFloat(
      getComputedStyle(document.documentElement).getPropertyValue("zoom") || "1",
    );
    return Number.isFinite(value) && value > 0 ? value : 1;
  }

  private setPosition(cursor: HTMLSpanElement, box: CaretBox): void {
    const zoom = this.rootZoom();
    cursor.style.left = `${Math.round(box.left / zoom)}px`;
    cursor.style.top = `${Math.round(box.top / zoom)}px`;
    cursor.style.height = `${Math.max(1, Math.round(box.height / zoom))}px`;
    this.applyClip(cursor, box, zoom);
  }

  private applyClip(
    cursor: HTMLSpanElement,
    box: CaretBox,
    zoom = this.rootZoom(),
  ): void {
    if (!this.clip) {
      cursor.style.clipPath = "";
      return;
    }
    const height = Math.max(1, box.height);
    const visibleTop = Math.max(box.top, this.clip.top);
    const visibleBottom = Math.min(box.top + height, this.clip.bottom);
    if (visibleBottom <= visibleTop) {
      cursor.style.clipPath = "inset(100%)";
      return;
    }
    const insetTop = Math.max(0, visibleTop - box.top) / zoom;
    const insetBottom = Math.max(0, box.top + height - visibleBottom) / zoom;
    cursor.style.clipPath = `inset(${insetTop.toFixed(2)}px 0 ${insetBottom.toFixed(2)}px 0)`;
  }

  private cancelMotion(cursor: HTMLSpanElement | null): void {
    this.motionSequence += 1;
    if (this.motionFrame) window.cancelAnimationFrame(this.motionFrame);
    this.motionFrame = 0;
    cursor?.classList.remove(jumpClass);
  }

  private jumpTo(cursor: HTMLSpanElement, box: CaretBox): void {
    cursor.classList.add(jumpClass);
    this.setPosition(cursor, box);
    const sequence = this.motionSequence;
    this.motionFrame = window.requestAnimationFrame(() => {
      this.motionFrame = window.requestAnimationFrame(() => {
        if (this.motionSequence !== sequence) return;
        this.motionFrame = 0;
        cursor.classList.remove(jumpClass);
      });
    });
  }

  private animateStraightPath(
    cursor: HTMLSpanElement,
    startRect: DOMRect,
    end: CaretBox,
  ): void {
    const startX = startRect.left;
    const startY = startRect.top;
    const deltaX = end.left - startX;
    const deltaY = end.top - startY;
    const startHeight = startRect.height;
    const zoom = this.rootZoom();
    const sequence = this.motionSequence;
    const startedAt = performance.now();

    cursor.classList.remove(jumpClass);
    cursor.classList.add(jumpClass);

    const step = (now: number) => {
      if (this.motionSequence !== sequence) return;
      const linear = Math.min(1, (now - startedAt) / motionDurationMs);
      const progress = cubicBezierEase(linear);
      const left = startX + deltaX * progress;
      const top = startY + deltaY * progress;
      const height = startHeight + (end.height - startHeight) * progress;
      cursor.style.left = `${(left / zoom).toFixed(2)}px`;
      cursor.style.top = `${(top / zoom).toFixed(2)}px`;
      cursor.style.height = `${Math.max(
        1,
        height / zoom,
      ).toFixed(2)}px`;
      this.applyClip(cursor, {
        left,
        top,
        height,
      }, zoom);
      if (linear < 1) {
        this.motionFrame = window.requestAnimationFrame(step);
        return;
      }
      this.motionFrame = 0;
      cursor.classList.remove(jumpClass);
      this.setPosition(cursor, end);
    };
    this.motionFrame = window.requestAnimationFrame(step);
  }

  private restartBlink(cursor: HTMLSpanElement): void {
    this.stopBlink();
    cursor.classList.remove(dimClass);
    if (
      document.documentElement.dataset.caretBlink === "steady" ||
      window.matchMedia?.("(prefers-reduced-motion: reduce)").matches
    ) {
      return;
    }
    this.blinkTimer = window.setInterval(() => {
      cursor.classList.toggle(dimClass);
    }, blinkHalfPeriodMs);
  }

  private stopBlink(): void {
    if (this.blinkTimer) window.clearInterval(this.blinkTimer);
    this.blinkTimer = 0;
    this.cursor?.classList.remove(dimClass);
  }
}

const overlay = new CaretOverlay();

export function acquireCaretOverlay(): CaretOverlayHandle {
  return overlay.acquire();
}
