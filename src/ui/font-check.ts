


























const sample = "mmmmWWQ0123ili English test font";


const fallbackFamilies = ["monospace", "serif", "sans-serif"] as const;







const availableFontFamilies = new Set<string>();


function normalizeFontFamily(name: string): string {
  return name.trim().replace(/^["']|["']$/g, "").trim();
}

export function isAvailableFontFamily(name: string): boolean {
  return availableFontFamilies.has(normalizeFontFamily(name));
}







export function canUseFontFamily(name: string): boolean {
  const family = normalizeFontFamily(name);
  if (!family) return true;


  if (isAvailableFontFamily(family)) {
    void document.fonts.load(`16px "${family}"`, sample);
    return true;
  }
  const measurementCanvas = document.createElement("canvas").getContext("2d");
  if (!measurementCanvas) return true;




  const detected = fontSizes.some((fontSize) =>
    fallbackFamilies.some((fallback) => {
      measurementCanvas.font = `${fontSize}px ${fallback}`;
      const fallbackWidth = measurementCanvas.measureText(sample).width;
      measurementCanvas.font = `${fontSize}px "${family}", ${fallback}`;
      const candidateWidth = measurementCanvas.measureText(sample).width;

      return Math.abs(candidateWidth - fallbackWidth) > 0.5;
    }),
  );
  if (detected) return true;




  return layoutDetectsFont(family);
}


function layoutDetectsFont(family: string): boolean {
  const alpha = document.createElement("span");
  const beta = document.createElement("span");
  for (const el of [alpha, beta]) {
    el.textContent = sample;
    el.style.cssText =
      "position:absolute;left:-9999px;top:0;visibility:hidden;white-space:pre;font-size:16px";
  }
  alpha.style.fontFamily = "monospace";
  beta.style.fontFamily = `"${family}", monospace`;
  document.body.append(alpha, beta);
  const difference = Math.abs(alpha.getBoundingClientRect().width - beta.getBoundingClientRect().width);
  alpha.remove();
  beta.remove();
  return difference > 0.5;
}


const fontSizes = [16, 24, 32] as const;









export function firstSelectableFontFamily(css: string): string | null {
  return selectableFontFamilies(css)[0] ?? null;
}

function withoutComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, "");
}








export function selectableFontFamilies(css: string): string[] {
  css = withoutComments(css);
  const match =
    /--font-doc\s*:\s*([^;]+);/.exec(css) ??
    /--font-family\s*:\s*([^;]+);/.exec(css);
  if (!match?.[1]) return [];
  const genericFamilies = new Set([
    "serif",
    "sans-serif",
    "monospace",
    "cursive",
    "fantasy",
    "system-ui",
    "ui-serif",
    "ui-sans-serif",
    "ui-monospace",
    "ui-rounded",
    "inherit",
    "initial",
    "unset",
    "-apple-system",
    "blinkmacsystemfont",
    "",
  ]);
  return match[1]
    .split(",")
    .map((x) => x.trim().replace(/^["']|["']$/g, "").trim())
    .filter((name) => name.length > 0 && !genericFamilies.has(name.toLowerCase()));
}

/** Font families supplied by `@font-face` rules in a theme stylesheet. */
export function declaredThemeFamilies(css: string): string[] {
  css = withoutComments(css);
  const families = new Set<string>();
  const rules = /@font-face\s*\{([^}]*)\}/gi;
  for (const match of css.matchAll(rules)) {
    const family = /font-family\s*:\s*([^;]+);/i.exec(match[1] ?? "");
    const name = family?.[1]?.trim().replace(/^["']|["']$/g, "").trim();
    if (name) families.add(name);
  }
  return [...families];
}

/**
 * A theme warning is only valid when its first preferred family is neither
 * bundled by the stylesheet nor installed. Later OS-specific fallbacks are
 * intentionally allowed to be absent on another platform.
 */
export function missingPreferredFontFamily(
  css: string,
  available: (family: string) => boolean = canUseFontFamily,
): string | null {
  const preferred = firstSelectableFontFamily(css);
  if (!preferred) return null;
  const preferredKey = normalizeFontFamily(preferred).toLowerCase();
  const bundled = declaredThemeFamilies(css).some(
    (family) => normalizeFontFamily(family).toLowerCase() === preferredKey,
  );
  if (bundled || available(preferred)) return null;
  return preferred;
}
