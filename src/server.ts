import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { z } from "zod";
import { auditHtml } from "./audit.js";
import { checkContrast } from "./contrast.js";
import { fetchHtml } from "./fetchUrl.js";
import { explainRule, knownRuleIds } from "./rules.js";

function jsonResult(data: unknown) {
  return {
    content: [{ type: "text" as const, text: JSON.stringify(data, null, 2) }],
    structuredContent: data as Record<string, unknown>,
  };
}

function errorResult(err: unknown) {
  return {
    content: [{ type: "text" as const, text: err instanceof Error ? err.message : String(err) }],
    isError: true,
  };
}

export function createServer(): McpServer {
  const server = new McpServer({ name: "access-mcp", version: "0.1.0" });

  server.registerTool(
    "audit_html",
    {
      title: "Audit HTML for accessibility issues",
      description:
        "Run static WCAG-oriented checks on an HTML string or component markup: image alt text, form labels, heading order, link text, button names, lang/title, duplicate ids, positive tabindex, and aria-hidden focusables. Returns a heuristic score and violations with severity, WCAG reference, element snippet, and a concrete fix. Static checks complement axe/manual testing; not a certification.",
      inputSchema: {
        html: z.string().min(1).max(2_000_000).describe("HTML document or fragment to audit"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ html }) => {
      try {
        return jsonResult(auditHtml(html));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "audit_url",
    {
      title: "Audit a public URL for accessibility issues",
      description:
        "Fetch a public http(s) URL (SSRF-guarded: localhost/private/link-local targets are blocked; 10s timeout; 2 MiB cap; HTML only) and run the same static checks as audit_html. Note: server-rendered HTML only — client-side rendered content is not executed.",
      inputSchema: {
        url: z.string().url().describe("Public http(s) URL to fetch and audit"),
      },
      annotations: { readOnlyHint: true, openWorldHint: true },
    },
    async ({ url }) => {
      try {
        const fetched = await fetchHtml(url);
        return jsonResult({ url: fetched.url, ...auditHtml(fetched.html) });
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "check_contrast",
    {
      title: "Check WCAG color contrast",
      description:
        "Compute the WCAG contrast ratio between foreground and background hex colors (#rgb or #rrggbb) and report AA/AAA pass/fail for normal and large text.",
      inputSchema: {
        foreground: z.string().describe("Foreground hex color, e.g. #1a1a1a"),
        background: z.string().describe("Background hex color, e.g. #ffffff"),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ foreground, background }) => {
      try {
        return jsonResult(checkContrast(foreground, background));
      } catch (err) {
        return errorResult(err);
      }
    },
  );

  server.registerTool(
    "explain_violation",
    {
      title: "Explain an accessibility rule",
      description: `Explain one audit rule in plain English with its WCAG reference and a fix example. Known rule ids: ${knownRuleIds().join(", ")}.`,
      inputSchema: {
        ruleId: z.string().describe(`Rule id, one of: ${knownRuleIds().join(", ")}`),
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
    },
    async ({ ruleId }) => {
      const rule = explainRule(ruleId);
      if (!rule) {
        return errorResult(new Error(`Unknown rule id "${ruleId}". Known ids: ${knownRuleIds().join(", ")}`));
      }
      return jsonResult(rule);
    },
  );

  return server;
}
