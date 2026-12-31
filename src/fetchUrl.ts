import { lookup } from "node:dns/promises";
import { isIP } from "node:net";

export interface FetchHtmlOptions {
  timeoutMs?: number;
  maxBytes?: number;
  maxRedirects?: number;
  fetchImpl?: typeof fetch;
  lookupImpl?: (hostname: string) => Promise<Array<{ address: string }>>;
}

const DEFAULT_TIMEOUT_MS = 10_000;
const DEFAULT_MAX_BYTES = 2 * 1024 * 1024; // 2 MiB of HTML is plenty for a static audit

function isPrivateIPv4(ip: string): boolean {
  const parts = ip.split(".").map(Number);
  if (parts.length !== 4 || parts.some((p) => Number.isNaN(p) || p < 0 || p > 255)) return true;
  const [a, b] = parts;
  return (
    a === 0 || // "this network"
    a === 10 || // private
    a === 127 || // loopback
    (a === 169 && b === 254) || // link-local (incl. cloud metadata 169.254.169.254)
    (a === 172 && b >= 16 && b <= 31) || // private
    (a === 192 && b === 168) || // private
    (a === 192 && b === 0) || // IETF special registry / TEST-NET-1 is 192.0.2.0/24
    (a === 198 && (b === 18 || b === 19)) || // benchmarking
    (a === 198 && b === 51) || // TEST-NET-2
    (a === 203 && b === 0) || // TEST-NET-3
    a >= 224 // multicast + reserved
  );
}

function isPrivateIPv6(ip: string): boolean {
  const lower = ip.toLowerCase().split("%")[0]; // strip zone id
  if (lower === "::1" || lower === "::") return true; // loopback / unspecified
  const mapped = lower.match(/^::ffff:(\d+\.\d+\.\d+\.\d+)$/);
  if (mapped) return isPrivateIPv4(mapped[1]);
  const firstHextet = Number.parseInt(lower.split(":")[0] || "0", 16);
  if ((firstHextet & 0xffc0) === 0xfe80) return true; // fe80::/10 link-local
  if ((firstHextet & 0xfe00) === 0xfc00) return true; // fc00::/7 unique-local
  if ((firstHextet & 0xff00) === 0xff00) return true; // multicast
  if (lower.startsWith("2001:db8:")) return true; // documentation range
  return false;
}

export function isBlockedIp(ip: string): boolean {
  const version = isIP(ip);
  if (version === 4) return isPrivateIPv4(ip);
  if (version === 6) return isPrivateIPv6(ip);
  return true; // not an IP at all — fail closed
}

/**
 * Validate a URL for fetching: http(s) only, no credentials, and the host must
 * resolve exclusively to public addresses. Throws with a clear reason.
 *
 * Known residual risk: DNS is checked here and re-resolved by fetch, so a
 * hostile DNS server could rebind between check and connect (TOCTOU). This
 * guard stops the common SSRF cases; do not expose audit_url as an
 * unauthenticated public service without a network-level egress policy.
 */
export async function assertPublicUrl(
  rawUrl: string,
  lookupImpl: FetchHtmlOptions["lookupImpl"] = (hostname) => lookup(hostname, { all: true, verbatim: true }),
): Promise<URL> {
  let url: URL;
  try {
    url = new URL(rawUrl);
  } catch {
    throw new Error(`Invalid URL: "${rawUrl}"`);
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    throw new Error(`Blocked URL scheme "${url.protocol}". Only http:// and https:// are allowed.`);
  }
  if (url.username || url.password) {
    throw new Error("URLs with embedded credentials are not allowed.");
  }
  const hostname = url.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  if (
    hostname === "localhost" ||
    hostname.endsWith(".localhost") ||
    hostname.endsWith(".local") ||
    hostname.endsWith(".internal")
  ) {
    throw new Error(`Blocked host "${hostname}": local/internal hostnames are not allowed.`);
  }
  if (isIP(hostname)) {
    if (isBlockedIp(hostname)) {
      throw new Error(`Blocked host "${hostname}": private, loopback, or link-local addresses are not allowed.`);
    }
    return url;
  }
  let addresses: Array<{ address: string }>;
  try {
    addresses = await lookupImpl(hostname);
  } catch {
    throw new Error(`Could not resolve host "${hostname}".`);
  }
  if (!addresses.length) throw new Error(`Could not resolve host "${hostname}".`);
  for (const { address } of addresses) {
    if (isBlockedIp(address)) {
      throw new Error(
        `Blocked host "${hostname}": it resolves to ${address}, a private, loopback, or link-local address.`,
      );
    }
  }
  return url;
}

/** Fetch HTML with SSRF guard (re-checked on every redirect), timeout, and size cap. */
export async function fetchHtml(rawUrl: string, options: FetchHtmlOptions = {}): Promise<{ url: string; html: string }> {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const maxBytes = options.maxBytes ?? DEFAULT_MAX_BYTES;
  const maxRedirects = options.maxRedirects ?? 3;
  const fetchImpl = options.fetchImpl ?? fetch;

  let current = rawUrl;
  for (let hop = 0; hop <= maxRedirects; hop++) {
    const url = await assertPublicUrl(current, options.lookupImpl);
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    let response: Response;
    try {
      response = await fetchImpl(url, {
        redirect: "manual",
        signal: controller.signal,
        headers: { accept: "text/html,application/xhtml+xml", "user-agent": "access-mcp/0.1 (+https://github.com/aanarakal/access-mcp)" },
      });
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") {
        throw new Error(`Timed out after ${timeoutMs}ms fetching ${url.toString()}`);
      }
      throw new Error(`Failed to fetch ${url.toString()}: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      clearTimeout(timer);
    }

    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      if (!location) throw new Error(`Redirect (${response.status}) without a Location header from ${url.toString()}`);
      if (hop === maxRedirects) throw new Error(`Too many redirects (>${maxRedirects}) starting from ${rawUrl}`);
      current = new URL(location, url).toString(); // re-validated at top of loop
      continue;
    }
    if (!response.ok) throw new Error(`HTTP ${response.status} fetching ${url.toString()}`);

    const contentType = response.headers.get("content-type") ?? "";
    if (!/^(text\/html|application\/xhtml\+xml)\b/i.test(contentType)) {
      throw new Error(`Refusing non-HTML response from ${url.toString()} (content-type: ${contentType || "none"})`);
    }
    const declared = Number(response.headers.get("content-length") ?? "0");
    if (declared > maxBytes) throw new Error(`Response too large: ${declared} bytes (cap ${maxBytes}).`);

    if (!response.body) throw new Error(`Empty response body from ${url.toString()}`);
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > maxBytes) {
        await reader.cancel().catch(() => undefined);
        throw new Error(`Response too large: exceeded ${maxBytes} bytes while reading ${url.toString()}`);
      }
      chunks.push(value);
    }
    const html = new TextDecoder("utf-8").decode(Buffer.concat(chunks));
    return { url: url.toString(), html };
  }
  throw new Error(`Too many redirects starting from ${rawUrl}`);
}
