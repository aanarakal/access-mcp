export interface ContrastResult {
  foreground: string;
  background: string;
  ratio: number;
  /** e.g. "4.54:1" */
  ratioText: string;
  aaNormalText: boolean;
  aaLargeText: boolean;
  aaaNormalText: boolean;
  aaaLargeText: boolean;
  wcag: string;
  verdict: string;
}

/** Parse #rgb, #rrggbb (with or without #). Throws on anything else. */
export function parseHexColor(input: string): { r: number; g: number; b: number; hex: string } {
  const raw = input.trim().replace(/^#/, "");
  if (/^[0-9a-fA-F]{3}$/.test(raw)) {
    const [r, g, b] = raw.split("").map((c) => parseInt(c + c, 16));
    return { r, g, b, hex: `#${raw.split("").map((c) => c + c).join("").toLowerCase()}` };
  }
  if (/^[0-9a-fA-F]{6}$/.test(raw)) {
    return {
      r: parseInt(raw.slice(0, 2), 16),
      g: parseInt(raw.slice(2, 4), 16),
      b: parseInt(raw.slice(4, 6), 16),
      hex: `#${raw.toLowerCase()}`,
    };
  }
  throw new Error(`Invalid hex color "${input}". Use #rgb or #rrggbb, e.g. #1a1a1a.`);
}

function relativeLuminance(r: number, g: number, b: number): number {
  const channel = (v: number) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  };
  return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
}

/** WCAG 2.x contrast ratio, 1 (none) to 21 (black on white). */
export function contrastRatio(foreground: string, background: string): number {
  const fg = parseHexColor(foreground);
  const bg = parseHexColor(background);
  const l1 = relativeLuminance(fg.r, fg.g, fg.b);
  const l2 = relativeLuminance(bg.r, bg.g, bg.b);
  const [lighter, darker] = l1 >= l2 ? [l1, l2] : [l2, l1];
  return (lighter + 0.05) / (darker + 0.05);
}

export function checkContrast(foreground: string, background: string): ContrastResult {
  const fg = parseHexColor(foreground);
  const bg = parseHexColor(background);
  const ratio = contrastRatio(foreground, background);
  const rounded = Math.round(ratio * 100) / 100;
  const aaNormalText = ratio >= 4.5;
  const aaLargeText = ratio >= 3;
  const aaaNormalText = ratio >= 7;
  const aaaLargeText = ratio >= 4.5;
  const verdict = aaaNormalText
    ? "Passes AAA for normal and large text."
    : aaNormalText
      ? "Passes AA for normal text (and AAA for large text), but not AAA for normal text."
      : aaLargeText
        ? "Passes AA for large text only (18pt+, or 14pt+ bold). Fails AA for normal text."
        : "Fails AA for both normal and large text. Darken the foreground or lighten the background (or vice versa).";
  return {
    foreground: fg.hex,
    background: bg.hex,
    ratio: rounded,
    ratioText: `${rounded.toFixed(2)}:1`,
    aaNormalText,
    aaLargeText,
    aaaNormalText,
    aaaLargeText,
    wcag: "WCAG 2.2 §1.4.3 Contrast (Minimum) (AA), §1.4.6 Contrast (Enhanced) (AAA)",
    verdict,
  };
}
