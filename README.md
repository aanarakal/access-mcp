# AccessMCP

**Give your AI agent accessibility eyes.** AccessMCP is a [Model Context Protocol](https://modelcontextprotocol.io) server that lets Claude, Cursor, and other MCP clients run static WCAG-oriented checks on HTML and public URLs — and get back violations with severity, the WCAG reference, the offending element, and a concrete fix the agent can apply.

Built by a principal frontend architect who does accessibility (WCAG / Section 508) work: the checks an experienced reviewer runs first, packaged as tools an agent can call in its edit loop.

> **Honest scope:** these are static checks on markup. They complement — and do not replace — axe-core in a real browser, keyboard testing, and screen-reader testing. AccessMCP is not a WCAG certification, and a clean report does not mean a page is accessible.

## Tools

| Tool | Input | What it does |
|---|---|---|
| `audit_html` | `html` string | Static checks on a document or component fragment: image alt text, form labels, heading order/emptiness, link text quality, button accessible names, `lang`/`<title>`, duplicate ids, positive `tabindex`, focusable content inside `aria-hidden`. Returns a heuristic 0–100 triage score plus violations (severity, WCAG ref, element snippet, fix). |
| `audit_url` | `url` | Fetches a public http(s) page and audits it. SSRF-guarded (see Security), 10s timeout, 2 MiB cap, HTML only. Server-rendered HTML only — no JavaScript execution. |
| `check_contrast` | `foreground`, `background` hex | WCAG contrast ratio with AA/AAA pass/fail for normal and large text. |
| `explain_violation` | `ruleId` | Plain-English explanation of a rule, its WCAG reference, and a fix example. |

Rule ids: `img-alt`, `input-label`, `heading-order`, `heading-empty`, `link-text`, `button-name`, `html-lang`, `page-title`, `duplicate-id`, `positive-tabindex`, `aria-hidden-focusable`.

Document-level rules (`html-lang`, `page-title`) only run on full documents, so auditing a component fragment doesn't produce false positives. The score deducts 10/7/4/2 points per critical/serious/moderate/minor violation (floor 0) — a triage heuristic, not a conformance measure.

## Quickstart

Requires Node.js 20+.

```bash
git clone https://github.com/aanarakal/access-mcp.git
cd access-mcp
npm install
npm run build
npm run demo    # audits examples/bad.html and prints the report
npm test        # 30 unit tests
npm run smoke   # MCP stdio smoke test: initialize + tools/list + tools/call
```

## Use it from an MCP client

Point your client at the built server over stdio. Claude Desktop (`claude_desktop_config.json`) and Cursor (`.muse/mcp.json`) both take this shape — see [`examples/`](examples/):

```json
{
  "mcpServers": {
    "access-mcp": {
      "command": "node",
      "args": ["/absolute/path/to/access-mcp/dist/index.js"]
    }
  }
}
```

Then ask your agent things like:

- “Audit this component's HTML for accessibility issues and fix what you find.”
- “Audit https://example.com and explain the critical violations.”
- “Does #777777 text on white pass WCAG AA?”

## Example output

Actual output from `npm run demo` against [`examples/bad.html`](examples/bad.html) (trimmed):

```text
AccessMCP demo — auditing examples/bad.html

Score: 14/100  (11 violations: 5 critical, 4 serious, 2 moderate, 0 minor)

[SERIOUS] html-lang — Missing lang attribute on <html>
  <html> has no lang attribute.
  Element: <html>
  WCAG 2.2 §3.1.1 Language of Page (A)
  Fix: <html lang="en">

[CRITICAL] img-alt — Image missing alt text
  Image has no alt attribute.
  Element: <img src="team.jpg" >
  WCAG 2.2 §1.1.1 Non-text Content (A)
  Fix: <img src="chart.png" alt="Revenue rose 12% in Q3">  <!-- decorative: alt="" -->

[CRITICAL] input-label — Form field missing a label
  Form field #email has no associated <label>, aria-label, or aria-labelledby.
  Element: <input id="email" type="email" placeholder="Email" >
  ...

Contrast demo: #777777 on #ffffff = 4.48:1 — Passes AA for large text only
(18pt+, or 14pt+ bold). Fails AA for normal text.
```

[`examples/good.html`](examples/good.html) — the same page fixed — scores 100/100 with zero violations, and a test keeps it that way.

## Architecture

The audit engine is deliberately separated from the MCP transport, so every rule is unit-testable without a client:

```mermaid
flowchart LR
    Client["MCP client<br/>(Claude / Cursor / agent)"] -->|stdio JSON-RPC| Server["src/server.ts<br/>tool registration + zod schemas"]
    Server --> Audit["src/audit.ts<br/>static rule engine"]
    Server --> Contrast["src/contrast.ts<br/>WCAG luminance math"]
    Server --> Fetch["src/fetchUrl.ts<br/>SSRF-guarded fetch"]
    Server --> Rules["src/rules.ts<br/>rule catalogue + explanations"]
    Fetch --> Audit
    Audit --> Rules
```

- `src/rules.ts` — single source of truth: severity, WCAG reference, explanation, fix example per rule.
- `src/audit.ts` — pure function `auditHtml(html) -> report`; simplified accessible-name computation (aria-label, aria-labelledby, content, image alt).
- `src/fetchUrl.ts` — the only network code, isolated so its guard is easy to review and test.
- `src/server.ts` / `src/index.ts` — thin MCP layer over the official TypeScript SDK.

## Security (`audit_url`)

Fetching arbitrary URLs from an agent tool is an SSRF surface, so `audit_url` is guarded:

- http(s) only; URLs with embedded credentials are rejected.
- `localhost`, `*.local`, `*.internal`, and IP literals in loopback/private/link-local/reserved ranges are blocked — including the cloud metadata address `169.254.169.254`.
- Hostnames are DNS-resolved and **every** returned address must be public.
- Redirects are followed manually (max 3) and **each hop is re-validated**, so a public URL can't redirect into your network.
- 10-second timeout, 2 MiB response cap enforced while streaming, HTML content types only.

Residual risk, stated plainly: DNS is checked, then re-resolved by `fetch`, so a hostile DNS server could rebind between check and connect (TOCTOU). This stops the common SSRF cases; don't expose `audit_url` as an unauthenticated public service without a network-level egress policy.

## Limitations

- Static markup only: no layout, no computed styles, no focus visibility, no color contrast from CSS (use `check_contrast` with known colors), no client-side rendering.
- Accessible-name computation is simplified — it does not implement the full accName algorithm (e.g. `aria-labelledby` chains into hidden content, embedded controls).
- Link-text quality uses a generic-phrase list; it can't judge whether descriptive text is *accurate*.
- Heading checks catch skipped/empty headings, not whether the outline makes sense.

## Roadmap

- [ ] Optional axe-core mode via headless browser for rendered-DOM checks
- [ ] More rules: `aria-*` validity, landmark presence, target size, `autocomplete` on personal-data fields
- [ ] SARIF / JSON report export for CI
- [ ] Streamable HTTP transport for hosted use (with the egress policy above)

## Author

Built by [Aan](https://github.com/aanarakal) — principal frontend architect working on AI-agent interfaces and web accessibility.

## License

[MIT](LICENSE)
