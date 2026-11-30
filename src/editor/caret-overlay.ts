export interface CaretBox {
  left: number;
  top: number;
  height: number;
}

export interface CaretOverlayHandle {
  show(box: CaretBox): void;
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
  private hideTimer = 0;
  private blinkTimer = 0;
  private motionFrame = 0;
  private motionSequence = 0;

  acquire(): CaretOverlayHandle {
    const token = {};
    return {
      show: (box) => this.show(token, box),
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

  private show(token: object, box: CaretBox): void {
    if (this.hideTimer) window.clearTimeout(this.hideTimer);
    this.hideTimer = 0;
    const ownerChanged = this.token !== null && this.token !== token;
    const lineChanged =
      this.box !== null && Math.abs(box.top - this.box.top) > 1;
    const cursor = this.ensureCursor();
    const previous = cursor.classList.contains(showClass)
      ? cursor.getBoundingClientRect()
      : null;
    this.cancelMotion(cursor);
    this.token = token;

    const motionDistance = previous
      ? Math.hypot(box.left - previous.left, box.top - previous.top)
      : 0;
    if ((ownerChanged && !previous) || motionDistance > maximumMotionDistance) {
      this.jumpTo(cursor, box);
    } else if ((ownerChanged || lineChanged) && previous) {
      this.animateStraightPath(cursor, previous, box);
    } else {
      this.setPosition(cursor, box);
    }
    this.box = { ...box };
    cursor.classList.add(showClass);
    this.restartBlink(cursor);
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
    this.box = null;
    this.stopBlink();
  }

  private destroy(token: object): void {
    if (this.token !== token) return;
    this.token = null;
    if (this.hideTimer) window.clearTimeout(this.hideTimer);
    this.hideTimer = 0;
    this.cancelMotion(this.cursor);
    this.box = null;
    this.cursor?.classList.remove(showClass);
    this.cursor?.classList.remove(jumpClass);
    this.stopBlink();
  }

  private setPosition(cursor: HTMLSpanElement, box: CaretBox): void {
    cursor.style.left = `${Math.round(box.left)}px`;
    cursor.style.top = `${Math.round(box.top)}px`;
    cursor.style.height = `${Math.max(1, Math.round(box.height))}px`;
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
    const sequence = this.motionSequence;
    const startedAt = performance.now();

    cursor.classList.remove(jumpClass);
    cursor.classList.add(jumpClass);

    const step = (now: number) => {
      if (this.motionSequence !== sequence) return;
      const linear = Math.min(1, (now - startedAt) / motionDurationMs);
      const progress = cubicBezierEase(linear);
      cursor.style.left = `${(startX + deltaX * progress).toFixed(2)}px`;
      cursor.style.top = `${(startY + deltaY * progress).toFixed(2)}px`;
      cursor.style.height = `${Math.max(
        1,
        startHeight + (end.height - startHeight) * progress,
      ).toFixed(2)}px`;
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
    if (window.matchMedia?.("(prefers-reduced-motion: reduce)").matches) return;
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
