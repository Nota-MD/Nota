export interface CaretBox {
  left: number;
  top: number;
  height: number;
}

export interface CaretOverlayHandle {
  show(box: CaretBox): void;
  hide(): void;
  destroy(): void;
}

const cursorClass = "nota-blink-caret";
const showClass = "nota-blink-caret-on";
const dimClass = "nota-blink-caret-dim";
const blinkHalfPeriodMs = 530;
const hideDelayMs = 60;

class CaretOverlay {
  private cursor: HTMLSpanElement | null = null;
  private token: object | null = null;
  private hideTimer = 0;
  private blinkTimer = 0;

  acquire(): CaretOverlayHandle {
    const token = {};
    return {
      show: (box) => this.show(token, box),
      hide: () => this.hide(token),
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
    this.token = token;

    const cursor = this.ensureCursor();
    cursor.style.left = `${Math.round(box.left)}px`;
    cursor.style.top = `${Math.round(box.top)}px`;
    cursor.style.height = `${Math.max(1, Math.round(box.height))}px`;
    cursor.classList.add(showClass);
    this.restartBlink(cursor);
  }

  private hide(token: object): void {
    if (this.token !== token) return;
    if (this.hideTimer) window.clearTimeout(this.hideTimer);
    this.hideTimer = window.setTimeout(() => {
      this.hideTimer = 0;
      if (this.token !== token || !this.cursor) return;
      this.cursor.classList.remove(showClass);
      this.stopBlink();
    }, hideDelayMs);
  }

  private destroy(token: object): void {
    if (this.token !== token) return;
    this.token = null;
    if (this.hideTimer) window.clearTimeout(this.hideTimer);
    this.hideTimer = 0;
    this.cursor?.classList.remove(showClass);
    this.stopBlink();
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
