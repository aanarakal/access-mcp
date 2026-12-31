import { parse, type HTMLElement } from "node-html-parser";
import { RULES, type Severity } from "./rules.js";

export interface Violation {
  ruleId: string;
  title: string;
  severity: Severity;
  wcag: string;
  message: string;
  element: string;
  fix: string;
}

export interface AuditReport {
  /** Heuristic 0-100 triage score. Not a WCAG conformance score. */
  score: number;
  summary: { total: number; critical: number; serious: number; moderate: number; minor: number };
  violations: Violation[];
  note: string;
}

const DEDUCTION: Record<Severity, number> = { critical: 10, serious: 7, moderate: 4, minor: 2 };
const GENERIC_LINK_TEXT = new Set([
  "click here", "here", "read more", "more", "learn more", "link", "this", "this link",
  "go", "info", "details", "see more", "continue", ">>", ">",
]);

function snippet(el: HTMLElement): string {
  const html = el.outerHTML.replace(/\s+/g, " ").trim();
  return html.length > 160 ? `${html.slice(0, 157)}...` : html;
}

function text(el: HTMLElement): string {
  return el.text.replace(/\s+/g, " ").trim();
}

/** Simplified accessible-name computation: aria-label, aria-labelledby, content, img alt. */
function accessibleName(el: HTMLElement, root: HTMLElement, includeContent = true): string {
  const ariaLabel = el.getAttribute("aria-label")?.trim();
  if (ariaLabel) return ariaLabel;
  const labelledBy = el.getAttribute("aria-labelledby")?.trim();
  if (labelledBy) {
    const parts = labelledBy
      .split(/\s+/)
      .map((id) => root.querySelector(`[id="${CSS.escape(id)}"]`))
      .filter((n): n is HTMLElement => n !== null)
      .map((n) => text(n))
      .filter(Boolean);
    if (parts.length) return parts.join(" ");
  }
  if (!includeContent) return "";
  const own = text(el);
  if (own) return own;
  const imgAlt = el.querySelector("img[alt]")?.getAttribute("alt")?.trim();
  if (imgAlt) return imgAlt;
  return "";
}

// CSS.escape is not in Node's global scope in all versions; tiny local fallback.
const CSS = {
  escape(value: string): string {
    return value.replace(/["\\]/g, "\\$&");
  },
};

function isFocusable(el: HTMLElement): boolean {
  if (el.hasAttribute("disabled")) return false;
  const tabindex = el.getAttribute("tabindex");
  if (tabindex !== undefined) {
    const n = Number.parseInt(tabindex, 10);
    if (!Number.isNaN(n)) return n >= 0;
  }
  const tag = el.tagName.toLowerCase();
  if (tag === "a" || tag === "area") return el.hasAttribute("href");
  if (["button", "select", "textarea", "summary", "iframe"].includes(tag)) return true;
  if (tag === "input") return (el.getAttribute("type") ?? "text").toLowerCase() !== "hidden";
  if (el.getAttribute("contenteditable")?.toLowerCase() === "true") return true;
  return false;
}

export function auditHtml(html: string): AuditReport {
  if (!html || !html.trim()) throw new Error("audit_html requires a non-empty HTML string.");
  const root = parse(html);
  const violations: Violation[] = [];
  const add = (ruleId: string, message: string, element: string) => {
    const rule = RULES[ruleId];
    violations.push({
      ruleId,
      title: rule.title,
      severity: rule.severity,
      wcag: rule.wcag,
      message,
      element,
      fix: rule.fixExample,
    });
  };

  // Document-level rules — only for full documents, not fragments/components.
  const htmlEl = root.querySelector("html");
  if (htmlEl) {
    if (!htmlEl.getAttribute("lang")?.trim()) {
      add("html-lang", "<html> has no lang attribute.", `<html${htmlEl.rawAttrs ? " " + htmlEl.rawAttrs.trim() : ""}>`);
    }
    const title = root.querySelector("title");
    if (!title || !text(title)) {
      add("page-title", "Document has no non-empty <title>.", title ? snippet(title) : "<head> (no <title>)");
    }
  }

  // Images
  for (const img of root.querySelectorAll("img")) {
    if (img.getAttribute("aria-hidden") === "true") continue;
    const role = img.getAttribute("role")?.toLowerCase();
    if (role === "presentation" || role === "none") continue;
    if (!img.hasAttribute("alt")) {
      add("img-alt", "Image has no alt attribute.", snippet(img));
    }
  }

  // Form fields
  const labelFors = new Set(
    root.querySelectorAll("label[for]").map((l) => l.getAttribute("for")).filter(Boolean),
  );
  for (const field of root.querySelectorAll("input, select, textarea")) {
    const type = (field.getAttribute("type") ?? "text").toLowerCase();
    if (field.tagName.toLowerCase() === "input" && ["hidden", "submit", "button", "reset"].includes(type)) continue;
    if (type === "image") {
      if (!field.getAttribute("alt")?.trim() && !accessibleName(field, root, false)) {
        add("input-label", 'Image input has no alt text naming its action.', snippet(field));
      }
      continue;
    }
    const id = field.getAttribute("id");
    const labelled =
      (id !== undefined && labelFors.has(id)) ||
      field.closest("label") !== null ||
      accessibleName(field, root, false) !== "";
    if (!labelled) {
      add(
        "input-label",
        `Form field${id ? ` #${id}` : ""} has no associated <label>, aria-label, or aria-labelledby.`,
        snippet(field),
      );
    }
  }

  // Headings
  let previousLevel = 0;
  for (const heading of root.querySelectorAll("h1, h2, h3, h4, h5, h6")) {
    const level = Number(heading.tagName.slice(1));
    if (!accessibleName(heading, root)) {
      add("heading-empty", `<h${level}> has no text.`, snippet(heading));
    }
    if (previousLevel !== 0 && level > previousLevel + 1) {
      add(
        "heading-order",
        `Heading jumps from h${previousLevel} to h${level}, skipping a level.`,
        snippet(heading),
      );
    }
    previousLevel = level;
  }

  // Links
  for (const link of root.querySelectorAll("a[href]")) {
    const name = accessibleName(link, root);
    if (!name) {
      add("link-text", "Link has no accessible name (no text, aria-label, or image alt).", snippet(link));
    } else if (GENERIC_LINK_TEXT.has(name.toLowerCase().replace(/[.!…]+$/, ""))) {
      add("link-text", `Link text "${name}" does not describe its destination.`, snippet(link));
    }
  }

  // Buttons
  for (const button of root.querySelectorAll("button, [role='button']")) {
    if (!accessibleName(button, root)) {
      add("button-name", "Button has no accessible name.", snippet(button));
    }
  }

  // Duplicate ids
  const seenIds = new Map<string, number>();
  for (const el of root.querySelectorAll("[id]")) {
    const id = el.getAttribute("id");
    if (!id) continue;
    const count = (seenIds.get(id) ?? 0) + 1;
    seenIds.set(id, count);
    if (count > 1) {
      add("duplicate-id", `id "${id}" is used ${count} times so far; ids must be unique.`, snippet(el));
    }
  }

  // Positive tabindex
  for (const el of root.querySelectorAll("[tabindex]")) {
    const value = Number.parseInt(el.getAttribute("tabindex") ?? "", 10);
    if (!Number.isNaN(value) && value > 0) {
      add("positive-tabindex", `tabindex="${value}" forces this element ahead in the tab order.`, snippet(el));
    }
  }

  // aria-hidden containing focusable content
  for (const hidden of root.querySelectorAll("[aria-hidden='true']")) {
    const focusable = [hidden, ...hidden.querySelectorAll("*")].filter(isFocusable);
    for (const el of focusable) {
      add(
        "aria-hidden-focusable",
        "Focusable element is inside aria-hidden=\"true\" and can receive keyboard focus while hidden from assistive tech.",
        snippet(el),
      );
    }
  }

  const summary = { total: violations.length, critical: 0, serious: 0, moderate: 0, minor: 0 };
  let score = 100;
  for (const v of violations) {
    summary[v.severity] += 1;
    score -= DEDUCTION[v.severity];
  }
  return {
    score: Math.max(0, score),
    summary,
    violations,
    note: "Static checks only. This complements — and does not replace — axe-core, keyboard testing, and screen-reader testing. It is not a WCAG certification.",
  };
}
