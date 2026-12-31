import { describe, expect, it } from "vitest";
import { checkContrast, contrastRatio, parseHexColor } from "../src/contrast.js";
import { explainRule, knownRuleIds } from "../src/rules.js";

describe("contrast", () => {
  it("black on white is 21:1 and passes everything", () => {
    const r = checkContrast("#000000", "#ffffff");
    expect(r.ratio).toBeCloseTo(21, 1);
    expect(r.aaNormalText && r.aaLargeText && r.aaaNormalText && r.aaaLargeText).toBe(true);
  });

  it("white on white is 1:1 and fails everything", () => {
    const r = checkContrast("#fff", "#ffffff");
    expect(r.ratio).toBeCloseTo(1, 5);
    expect(r.aaNormalText || r.aaLargeText).toBe(false);
  });

  it("#767676 on white ≈ 4.54:1 — the lightest grey passing AA normal text", () => {
    const r = checkContrast("#767676", "#ffffff");
    expect(r.ratio).toBeGreaterThan(4.5);
    expect(r.ratio).toBeLessThan(4.6);
    expect(r.aaNormalText).toBe(true);
    expect(r.aaaNormalText).toBe(false);
  });

  it("#777777 on white ≈ 4.48:1 — just fails AA normal, passes AA large", () => {
    const r = checkContrast("#777777", "#ffffff");
    expect(r.ratio).toBeGreaterThan(4.4);
    expect(r.ratio).toBeLessThan(4.5);
    expect(r.aaNormalText).toBe(false);
    expect(r.aaLargeText).toBe(true);
  });

  it("is symmetric and accepts shorthand / no-hash hex", () => {
    expect(contrastRatio("000", "fff")).toBeCloseTo(contrastRatio("#ffffff", "#000000"), 10);
    expect(parseHexColor("#AbC")).toEqual({ r: 170, g: 187, b: 204, hex: "#aabbcc" });
  });

  it("rejects invalid colors", () => {
    expect(() => checkContrast("red", "#fff")).toThrow(/Invalid hex/);
    expect(() => checkContrast("#12345", "#fff")).toThrow(/Invalid hex/);
    expect(() => checkContrast("rgb(0,0,0)", "#fff")).toThrow(/Invalid hex/);
  });
});

describe("explain_violation data", () => {
  it("explains every known rule and rejects unknown ids", () => {
    for (const id of knownRuleIds()) {
      const rule = explainRule(id);
      expect(rule?.explanation.length).toBeGreaterThan(40);
      expect(rule?.fixExample.length).toBeGreaterThan(0);
      expect(rule?.wcag).toMatch(/WCAG/);
    }
    expect(explainRule("IMG-ALT")?.id).toBe("img-alt"); // case-insensitive
    expect(explainRule("nope")).toBeUndefined();
  });
});
