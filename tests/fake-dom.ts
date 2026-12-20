/**
 * Minimal DOM surface used by host integration tests that exercise the
 * published Core package without installing jsdom.
 */

export type FakeEvent = {
  type: string;
  target: fakeElement;
  preventDefault: () => void;
  stopPropagation: () => void;
  defaultPrevented: boolean;
  key?: string;
};

export class fakeElement {
  readonly tagName: string;
  readonly nodeType = 1;
  readonly namespaceURI: string | null = null;
  parentNode: fakeElement | null = null;
  childNodes: fakeElement[] = [];

  className = "";
  contentEditable = "";
  hidden = false;
  spellcheck = true;
  placeholder = "";
  rows = 0;
  type = "";
  value = "";
  text = "";
  readonly dataset: Record<string, string> = {};
  readonly attributes: Record<string, string> = {};
  readonly style: Record<string, string> & {
    setProperty: (name: string, value: string) => void;
  } = (() => {
    const table: Record<string, string> = {};
    return Object.assign(table, {
      setProperty: (name: string, value: string) => {
        table[name] = value;
      },
    });
  })();
  private readonly listeners = new Map<string, ((event: FakeEvent) => void)[]>();

  constructor(tagName: string, namespaceURI: string | null = null) {
    this.tagName = tagName.toUpperCase();
    this.namespaceURI = namespaceURI;
  }

  readonly classList = {
    add: (...names: string[]): void => {
      const values = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const name of names) values.add(name);
      this.className = [...values].join(" ");
    },
    remove: (...names: string[]): void => {
      const values = new Set(this.className.split(/\s+/).filter(Boolean));
      for (const name of names) values.delete(name);
      this.className = [...values].join(" ");
    },
    contains: (name: string): boolean => this.className.split(/\s+/).includes(name),
    toggle: (name: string, force?: boolean): void => {
      const add = force ?? !this.classList.contains(name);
      if (add) this.classList.add(name);
      else this.classList.remove(name);
    },
  };

  get isConnected(): boolean {
    return true;
  }

  get firstChild(): fakeElement | null {
    return this.childNodes[0] ?? null;
  }

  get textContent(): string {
    if (this.tagName === "#TEXT") return this.text;
    return this.childNodes.map((child) => child.textContent).join("");
  }

  set textContent(value: string) {
    this.childNodes = [];
    if (!value) return;
    const node = new fakeElement("#text");
    node.text = value;
    this.appendChild(node);
  }

  appendChild<T extends fakeElement>(child: T): T {
    child.parentNode?.removeChild(child);
    child.parentNode = this;
    this.childNodes.push(child);
    return child;
  }

  removeChild<T extends fakeElement>(child: T): T {
    const index = this.childNodes.indexOf(child);
    if (index >= 0) this.childNodes.splice(index, 1);
    child.parentNode = null;
    return child;
  }

  remove(): void {
    this.parentNode?.removeChild(this);
  }

  append(...nodes: (fakeElement | string)[]): void {
    for (const child of nodes) {
      if (typeof child === "string") {
        const node = new fakeElement("#text");
        node.text = child;
        this.appendChild(node);
      } else {
        this.appendChild(child);
      }
    }
  }

  replaceChildren(...nodes: fakeElement[]): void {
    for (const child of this.childNodes) child.parentNode = null;
    this.childNodes = [];
    for (const child of nodes) this.appendChild(child);
  }

  setAttribute(name: string, value: string): void {
    this.attributes[name] = value;
  }

  getAttribute(name: string): string | null {
    return this.attributes[name] ?? null;
  }

  removeAttribute(name: string): void {
    delete this.attributes[name];
  }

  addEventListener(type: string, listener: (event: FakeEvent) => void): void {
    const values = this.listeners.get(type) ?? [];
    values.push(listener);
    this.listeners.set(type, values);
  }

  removeEventListener(type: string, listener: (event: FakeEvent) => void): void {
    this.listeners.set(
      type,
      (this.listeners.get(type) ?? []).filter((entry) => entry !== listener),
    );
  }

  dispatch(type: string, event: Partial<FakeEvent> = {}): FakeEvent {
    const value = {
      type,
      target: this,
      defaultPrevented: false,
      preventDefault(): void {
        value.defaultPrevented = true;
      },
      stopPropagation(): void {},
      ...event,
    } as FakeEvent;
    for (const listener of this.listeners.get(type) ?? []) listener(value);
    return value;
  }

  getBoundingClientRect(): Record<string, number> {
    return { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0 };
  }
}

export function installFakedocument(): void {
  const body = new fakeElement("body");
  (globalThis as unknown as { document: unknown }).document = {
    body,
    createElement: (tag: string) => new fakeElement(tag),
    createElementNS: (namespace: string, tag: string) =>
      new fakeElement(tag, namespace),
    createTextNode: (text: string) => {
      const node = new fakeElement("#text");
      node.textContent = text;
      return node;
    },
  };
}
