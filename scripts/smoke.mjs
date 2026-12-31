// Smoke-test the built MCP server over stdio: initialize, tools/list, tools/call.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";

const here = dirname(fileURLToPath(import.meta.url));
const server = spawn("node", [join(here, "..", "dist", "index.js")], {
  stdio: ["pipe", "pipe", "inherit"],
});

let buffer = "";
const pending = new Map();
server.stdout.on("data", (chunk) => {
  buffer += chunk.toString();
  let idx;
  while ((idx = buffer.indexOf("\n")) >= 0) {
    const line = buffer.slice(0, idx).trim();
    buffer = buffer.slice(idx + 1);
    if (!line) continue;
    const msg = JSON.parse(line);
    if (msg.id !== undefined && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
    }
  }
});

let nextId = 1;
function request(method, params) {
  const id = nextId++;
  return new Promise((resolve, reject) => {
    pending.set(id, resolve);
    server.stdin.write(JSON.stringify({ jsonrpc: "2.0", id, method, params }) + "\n");
    setTimeout(() => reject(new Error(`Timed out waiting for ${method}`)), 10_000);
  });
}
function notify(method, params) {
  server.stdin.write(JSON.stringify({ jsonrpc: "2.0", method, params }) + "\n");
}

const init = await request("initialize", {
  protocolVersion: "2024-11-05",
  capabilities: {},
  clientInfo: { name: "access-mcp-smoke", version: "0.1.0" },
});
console.log("initialize ->", JSON.stringify(init.result.serverInfo), "protocol", init.result.protocolVersion);
notify("notifications/initialized", {});

const tools = await request("tools/list", {});
const names = tools.result.tools.map((t) => t.name);
console.log("tools/list ->", names.join(", "));

const call = await request("tools/call", {
  name: "check_contrast",
  arguments: { foreground: "#767676", background: "#ffffff" },
});
console.log("tools/call check_contrast ->", call.result.content[0].text.replace(/\s+/g, " ").slice(0, 220));

const audit = await request("tools/call", {
  name: "audit_html",
  arguments: { html: '<html><body><img src="x.jpg"><a href="/p">click here</a></body></html>' },
});
const parsed = JSON.parse(audit.result.content[0].text);
console.log(
  "tools/call audit_html -> score",
  parsed.score,
  "rules",
  parsed.violations.map((v) => v.ruleId).join(", "),
);

server.kill();
const expected = ["audit_html", "audit_url", "check_contrast", "explain_violation"];
const ok = expected.every((n) => names.includes(n)) && parsed.violations.length > 0;
console.log(ok ? "SMOKE OK" : "SMOKE FAILED");
process.exit(ok ? 0 : 1);
