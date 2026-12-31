import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { auditHtml } from "../src/audit.js";

const ruleIds = (html: string) => auditHtml(html).violations.map((v) => v.ruleId);
const doc = (body: string, head = "<title>T</title>", attrs = 'lang="en"') =>
  `<!doctype html><html ${attrs}><head>${head}</head><body>${body}</body></html>`;

describe("auditHtml — each rule fires", () => {
  it("img-alt: missing alt fires; alt text and decorative alt='' do not", () => {
    expect(ruleIds(doc('<img src="a.jpg">'))).toContain("img-alt");
    expect(ruleIds(doc('<img src="a.jpg" alt="A cat">'))).not.toContain("img-alt");
    expect(ruleIds(doc('<img src="a.jpg" alt="">'))).not.toContain("img-alt");
    expect(ruleIds(doc('<img src="a.jpg" role="presentation">'))).not.toContain("img-alt");
  });

  it("input-label: placeholder-only fires; label for, wrapping label, aria-label do not", () => {
    expect(ruleIds(doc('<input id="e" type="email" placeholder="Email">'))).toContain("input-label");
    expect(ruleIds(doc('<label for="e">Email</label><input id="e" type="email">'))).not.toContain("input-label");
    expect(ruleIds(doc('<label>Email <input type="email"></label>'))).not.toContain("input-label");
    expect(ruleIds(doc('<input type="email" aria-label="Email">'))).not.toContain("input-label");
    expect(ruleIds(doc('<span id="l">Email</span><input type="email" aria-labelledby="l">'))).not.toContain("input-label");
    expect(ruleIds(doc('<input type="hidden" name="x"><input type="submit" value="Send">'))).not.toContain("input-label");
    expect(ruleIds(doc("<select><option>A</option></select>"))).toContain("input-label");
    expect(ruleIds(doc("<textarea></textarea>"))).toContain("input-label");
  });

  it("heading-order: h1->h3 fires; sequential and decreasing do not", () => {
    expect(ruleIds(doc("<h1>A</h1><h3>B</h3>"))).toContain("heading-order");
    expect(ruleIds(doc("<h1>A</h1><h2>B</h2><h3>C</h3><h2>D</h2>"))).not.toContain("heading-order");
  });

  it("heading-empty fires on textless heading", () => {
    expect(ruleIds(doc("<h1>A</h1><h2></h2>"))).toContain("heading-empty");
    expect(ruleIds(doc("<h1>A</h1><h2>B</h2>"))).not.toContain("heading-empty");
  });

  it("link-text: generic and empty fire; descriptive and aria-label do not", () => {
    expect(ruleIds(doc('<a href="/p">click here</a>'))).toContain("link-text");
    expect(ruleIds(doc('<a href="/p">Read more</a>'))).toContain("link-text");
    expect(ruleIds(doc('<a href="/p"></a>'))).toContain("link-text");
    expect(ruleIds(doc('<a href="/p">See pricing</a>'))).not.toContain("link-text");
    expect(ruleIds(doc('<a href="/p" aria-label="See pricing">→</a>'))).not.toContain("link-text");
    expect(ruleIds(doc('<a href="/p"><img src="i.png" alt="Pricing"></a>'))).not.toContain("link-text");
  });

  it("button-name: icon-only fires; text and aria-label do not", () => {
    expect(ruleIds(doc("<button><svg></svg></button>"))).toContain("button-name");
    expect(ruleIds(doc("<button>Save</button>"))).not.toContain("button-name");
    expect(ruleIds(doc('<button aria-label="Close">×</button>'))).not.toContain("button-name");
  });

  it("html-lang and page-title fire on full documents, not fragments", () => {
    expect(ruleIds(doc("<h1>A</h1>", "<title>T</title>", ""))).toContain("html-lang");
    expect(ruleIds(doc("<h1>A</h1>", ""))).toContain("page-title");
    expect(ruleIds(doc("<h1>A</h1>", "<title>  </title>"))).toContain("page-title");
    const fragment = ruleIds("<h1>A</h1><p>Hello</p>");
    expect(fragment).not.toContain("html-lang");
    expect(fragment).not.toContain("page-title");
  });

  it("duplicate-id fires once per extra occurrence", () => {
    const ids = ruleIds(doc('<div id="x"></div><span id="x"></span><p id="x"></p>'));
    expect(ids.filter((i) => i === "duplicate-id")).toHaveLength(2);
    expect(ruleIds(doc('<div id="x"></div><span id="y"></span>'))).not.toContain("duplicate-id");
  });

  it("positive-tabindex: >0 fires; 0 and -1 do not", () => {
    expect(ruleIds(doc('<div tabindex="2">x</div>'))).toContain("positive-tabindex");
    expect(ruleIds(doc('<div tabindex="0">x</div><div tabindex="-1">y</div>'))).not.toContain("positive-tabindex");
  });

  it("aria-hidden-focusable fires; tabindex=-1 and disabled do not", () => {
    expect(ruleIds(doc('<div aria-hidden="true"><a href="/x">x</a></div>'))).toContain("aria-hidden-focusable");
    expect(ruleIds(doc('<div aria-hidden="true"><button>Go</button></div>'))).toContain("aria-hidden-focusable");
    expect(ruleIds(doc('<div aria-hidden="true"><a href="/x" tabindex="-1">x</a></div>'))).not.toContain("aria-hidden-focusable");
    expect(ruleIds(doc('<div aria-hidden="true"><button disabled>Go</button></div>'))).not.toContain("aria-hidden-focusable");
    expect(ruleIds(doc('<div aria-hidden="true"><p>Decorative</p></div>'))).not.toContain("aria-hidden-focusable");
  });
});

describe("auditHtml — report shape", () => {
  it("good.html scores 100 with zero violations", () => {
    const html = readFileSync(new URL("../examples/good.html", import.meta.url), "utf8");
    const report = auditHtml(html);
    expect(report.violations).toEqual([]);
    expect(report.score).toBe(100);
  });

  it("bad.html triggers the expected rule set and a low score", () => {
    const html = readFileSync(new URL("../examples/bad.html", import.meta.url), "utf8");
    const report = auditHtml(html);
    const ids = new Set(report.violations.map((v) => v.ruleId));
    for (const expected of [
      "html-lang", "page-title", "heading-order", "img-alt", "input-label",
      "duplicate-id", "link-text", "button-name", "positive-tabindex", "aria-hidden-focusable",
    ]) {
      expect(ids, `expected ${expected}`).toContain(expected);
    }
    expect(report.score).toBeLessThan(50);
    expect(report.summary.total).toBe(report.violations.length);
    for (const v of report.violations) {
      expect(v.wcag).toMatch(/WCAG/);
      expect(v.fix.length).toBeGreaterThan(0);
      expect(v.element.length).toBeGreaterThan(0);
    }
  });

  it("rejects empty HTML", () => {
    expect(() => auditHtml("   ")).toThrow(/non-empty/);
  });
});
