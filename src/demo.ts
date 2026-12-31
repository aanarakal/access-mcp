import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import { auditHtml } from "./audit.js";
import { checkContrast } from "./contrast.js";

const here = dirname(fileURLToPath(import.meta.url));
const badHtml = await readFile(join(here, "..", "examples", "bad.html"), "utf8");
const report = auditHtml(badHtml);

console.log("AccessMCP demo — auditing examples/bad.html\n");
console.log(
  `Score: ${report.score}/100  (${report.summary.total} violations: ` +
    `${report.summary.critical} critical, ${report.summary.serious} serious, ` +
    `${report.summary.moderate} moderate, ${report.summary.minor} minor)\n`,
);
for (const v of report.violations) {
  console.log(`[${v.severity.toUpperCase()}] ${v.ruleId} — ${v.title}`);
  console.log(`  ${v.message}`);
  console.log(`  Element: ${v.element}`);
  console.log(`  ${v.wcag}`);
  console.log(`  Fix: ${v.fix.split("\n")[0]}\n`);
}
const contrast = checkContrast("#777777", "#ffffff");
console.log(`Contrast demo: #777777 on #ffffff = ${contrast.ratioText} — ${contrast.verdict}`);
console.log(`\n${report.note}`);
