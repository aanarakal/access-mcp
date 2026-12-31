export type Severity = "critical" | "serious" | "moderate" | "minor";

export interface RuleInfo {
  id: string;
  title: string;
  severity: Severity;
  wcag: string;
  explanation: string;
  fixExample: string;
}

/** Single source of truth for every rule the engine can emit. */
export const RULES: Record<string, RuleInfo> = {
  "img-alt": {
    id: "img-alt",
    title: "Image missing alt text",
    severity: "critical",
    wcag: "WCAG 2.2 §1.1.1 Non-text Content (A)",
    explanation:
      "A screen reader has nothing to announce for this image, so its meaning is lost. Every informative image needs alt text that conveys the same information; purely decorative images should be hidden from assistive tech with an empty alt.",
    fixExample: '<img src="chart.png" alt="Revenue rose 12% in Q3">  <!-- decorative: alt="" -->',
  },
  "input-label": {
    id: "input-label",
    title: "Form field missing a label",
    severity: "critical",
    wcag: "WCAG 2.2 §1.3.1 Info and Relationships (A), §3.3.2 Labels or Instructions (A), §4.1.2 Name, Role, Value (A)",
    explanation:
      "This field has no programmatically associated label, so assistive tech cannot announce what to type. A placeholder is not a label: it disappears while typing and is not reliably announced.",
    fixExample: '<label for="email">Email</label>\n<input id="email" type="email" autocomplete="email">',
  },
  "heading-order": {
    id: "heading-order",
    title: "Heading level skipped",
    severity: "moderate",
    wcag: "WCAG 2.2 §1.3.1 Info and Relationships (A), §2.4.6 Headings and Labels (AA)",
    explanation:
      "Headings jumped a level (for example h2 straight to h4). Screen-reader users navigate by heading outline; a skip suggests missing content and breaks the document structure. Choose heading levels by structure, not by font size.",
    fixExample: "<h2>Section</h2>\n<h3>Subsection</h3>  <!-- not <h4> -->",
  },
  "heading-empty": {
    id: "heading-empty",
    title: "Empty heading",
    severity: "moderate",
    wcag: "WCAG 2.2 §1.3.1 Info and Relationships (A), §2.4.6 Headings and Labels (AA)",
    explanation:
      "A heading with no text is announced as a blank stop in the heading outline. Remove it, or give it the text it was meant to carry.",
    fixExample: "<h2>Getting started</h2>",
  },
  "link-text": {
    id: "link-text",
    title: "Link text does not describe its destination",
    severity: "serious",
    wcag: "WCAG 2.2 §2.4.4 Link Purpose (In Context) (A)",
    explanation:
      "Link text like 'click here' or 'read more' tells a screen-reader user nothing when links are listed out of context. Name the destination or action in the link itself.",
    fixExample: '<a href="/pricing">See pricing plans</a>  <!-- not "click here" -->',
  },
  "button-name": {
    id: "button-name",
    title: "Button has no accessible name",
    severity: "critical",
    wcag: "WCAG 2.2 §4.1.2 Name, Role, Value (A)",
    explanation:
      "This button would be announced as just 'button'. Icon-only buttons need an aria-label (or visually hidden text) saying what they do.",
    fixExample: '<button aria-label="Close dialog">×</button>',
  },
  "html-lang": {
    id: "html-lang",
    title: "Missing lang attribute on <html>",
    severity: "serious",
    wcag: "WCAG 2.2 §3.1.1 Language of Page (A)",
    explanation:
      "Without a declared language, screen readers may pronounce the page with the wrong speech synthesizer rules. Declare the primary language of the page.",
    fixExample: '<html lang="en">',
  },
  "page-title": {
    id: "page-title",
    title: "Missing or empty page <title>",
    severity: "serious",
    wcag: "WCAG 2.2 §2.4.2 Page Titled (A)",
    explanation:
      "The title is the first thing announced on page load and labels the tab/history entry. Every page needs a short, unique, descriptive title.",
    fixExample: "<title>Pricing — AccessMCP</title>",
  },
  "duplicate-id": {
    id: "duplicate-id",
    title: "Duplicate id attribute",
    severity: "serious",
    wcag: "WCAG 2.2 §1.3.1 Info and Relationships (A), §4.1.2 Name, Role, Value (A)",
    explanation:
      "Ids must be unique. Duplicates break label associations (label for=), aria-labelledby/describedby references, and fragment links — they resolve to the first match, which may be the wrong element.",
    fixExample: '<label for="email-work">Work email</label>\n<input id="email-work" type="email">',
  },
  "positive-tabindex": {
    id: "positive-tabindex",
    title: "Positive tabindex disrupts focus order",
    severity: "moderate",
    wcag: "WCAG 2.2 §2.4.3 Focus Order (A)",
    explanation:
      "tabindex values above 0 force elements to the front of the tab order in numeric sequence, which almost always diverges from the visual/reading order. Use tabindex=\"0\" to join the natural order, or fix the DOM order instead.",
    fixExample: '<div tabindex="0">…</div>  <!-- not tabindex="3" -->',
  },
  "aria-hidden-focusable": {
    id: "aria-hidden-focusable",
    title: "Focusable element inside aria-hidden",
    severity: "critical",
    wcag: "WCAG 2.2 §4.1.2 Name, Role, Value (A), §2.4.3 Focus Order (A)",
    explanation:
      "aria-hidden removes content from the accessibility tree, but a focusable element inside it can still receive keyboard focus — landing the user on something their screen reader cannot see. Remove aria-hidden, or make the element non-focusable (tabindex=\"-1\" and disabled where applicable) while hidden.",
    fixExample: '<div aria-hidden="true"><a href="/x" tabindex="-1">…</a></div>',
  },
};

export function explainRule(ruleId: string): RuleInfo | undefined {
  return RULES[ruleId.trim().toLowerCase()];
}

export function knownRuleIds(): string[] {
  return Object.keys(RULES).sort();
}
