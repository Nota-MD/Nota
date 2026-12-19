

const drawDistributeLimit = 32_000;
const maxCanvasPixels = 64_000_000;

function serializedImageMarkup(
  doc: Document,
  width: number,
  height: number,
): string {
  const xhtml = "http://www.w3.org/1999/xhtml";
  const root = document.createElementNS(xhtml, "div");
  for (const node of doc.head.querySelectorAll("style, link[rel='stylesheet']")) {
    if (node instanceof HTMLStyleElement) {
      const style = document.createElementNS(xhtml, "style");
      if (node.media) style.setAttribute("media", node.media);
      style.textContent = node.textContent ?? "";
      root.append(style);
      continue;
    }
    if (node instanceof HTMLLinkElement) {
      const link = document.createElementNS(xhtml, "link");
      link.setAttribute("rel", "stylesheet");
      link.setAttribute(
        "href",
        new URL(node.getAttribute("href") ?? "", doc.baseURI).href,
      );
      if (node.media) link.setAttribute("media", node.media);
      root.append(link);
    }
  }
  const body = doc.body.cloneNode(true) as HTMLElement;
  const bodyStyle = body.getAttribute("style");
  body.setAttribute(
    "style",
    `width:${width}px;min-height:${height}px;${bodyStyle ?? ""}`,
  );
  root.append(body);
  return new XMLSerializer().serializeToString(root);
}

function imageCanvasScale(width: number, height: number): number {
  const dimensionScale = Math.min(
    2,
    drawDistributeLimit / width,
    drawDistributeLimit / height,
  );
  const pixelScale = Math.sqrt(maxCanvasPixels / (width * height));
  return Math.max(0.01, Math.min(dimensionScale, pixelScale));
}

function loadSvgImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const image = new Image();
    image.addEventListener("load", () => resolve(image), { once: true });
    image.addEventListener(
      "error",
      () => reject(new Error("Could not decode the exported document image")),
      { once: true },
    );
    image.src = url;
  });
}

function svgDataUrl(svg: string): string {
  const bytes = new TextEncoder().encode(svg);
  const chunkSize = 0x8000;
  let binary = "";
  for (let offset = 0; offset < bytes.length; offset += chunkSize) {
    binary += String.fromCharCode(
      ...bytes.subarray(offset, Math.min(offset + chunkSize, bytes.length)),
    );
  }
  return `data:image/svg+xml;base64,${btoa(binary)}`;
}

export async function htmlToPngBase64(html: string): Promise<string> {
  const frame = document.createElement("iframe");
  frame.setAttribute("sandbox", "allow-same-origin");
  frame.style.cssText =
    "position:fixed;left:-100000px;top:0;width:1200px;height:900px;visibility:hidden;pointer-events:none;border:0";
  frame.srcdoc = html;
  document.body.appendChild(frame);
  try {
    await new Promise<void>((resolve, reject) => {
      frame.addEventListener("load", () => resolve(), { once: true });
      frame.addEventListener("error", () => reject(new Error("HTML preview failed to load")), { once: true });
    });
    const doc = frame.contentDocument;
    if (!doc?.documentElement || !doc.body) throw new Error("HTML preview has no document tree");
    await doc.fonts?.ready.catch(() => {});
    await Promise.all(
      [...doc.images].map((image) =>
        image.complete
          ? Promise.resolve()
          : new Promise<void>((resolve) => {
              image.addEventListener("load", () => resolve(), { once: true });
              image.addEventListener("error", () => resolve(), { once: true });
            }),
      ),
    );
    await new Promise((resolve) => requestAnimationFrame(resolve));

    const width = Math.max(800, Math.ceil(doc.documentElement.scrollWidth));
    const height = Math.max(1, Math.ceil(doc.documentElement.scrollHeight));
    if (height > drawDistributeLimit * 4) throw new Error("Document is too long to render safely as one image");
    const scale = imageCanvasScale(width, height);
    const markup = serializedImageMarkup(doc, width, height);
    const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">
<foreignObject width="100%" height="100%">
${markup}
</foreignObject>
</svg>`;
    const image = await loadSvgImage(svgDataUrl(svg));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Could not create the image canvas");
    context.fillStyle = "#fff";
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/png");
    const prefix = "data:image/png;base64,";
    if (!dataUrl.startsWith(prefix)) {
      throw new Error("Could not encode the exported document as PNG");
    }
    return dataUrl.slice(prefix.length);
  } finally {
    frame.remove();
  }
}
