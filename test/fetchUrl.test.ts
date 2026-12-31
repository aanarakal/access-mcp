import { describe, expect, it } from "vitest";
import { assertPublicUrl, fetchHtml, isBlockedIp } from "../src/fetchUrl.js";

const publicLookup = async () => [{ address: "93.184.216.34" }]; // example.com's public IP shape

describe("isBlockedIp", () => {
  it("blocks loopback, private, link-local, metadata, reserved", () => {
    for (const ip of [
      "127.0.0.1", "10.0.0.5", "172.16.0.1", "172.31.255.255", "192.168.1.1",
      "169.254.169.254", "0.0.0.0", "224.0.0.1", "255.255.255.255",
      "::1", "::", "fe80::1", "fd00::1", "fc00::1", "ff02::1", "::ffff:127.0.0.1",
    ]) {
      expect(isBlockedIp(ip), ip).toBe(true);
    }
  });
  it("allows public addresses", () => {
    for (const ip of ["93.184.216.34", "8.8.8.8", "172.32.0.1", "2606:4700:4700::1111"]) {
      expect(isBlockedIp(ip), ip).toBe(false);
    }
  });
});

describe("assertPublicUrl (SSRF guard)", () => {
  it("blocks non-http schemes, credentials, localhost, private literals", async () => {
    await expect(assertPublicUrl("file:///etc/passwd")).rejects.toThrow(/scheme/);
    await expect(assertPublicUrl("ftp://example.com/")).rejects.toThrow(/scheme/);
    await expect(assertPublicUrl("https://user:pass@example.com/")).rejects.toThrow(/credentials/);
    await expect(assertPublicUrl("http://localhost:3000/")).rejects.toThrow(/Blocked host/);
    await expect(assertPublicUrl("http://127.0.0.1/admin")).rejects.toThrow(/Blocked host/);
    await expect(assertPublicUrl("http://169.254.169.254/latest/meta-data/")).rejects.toThrow(/Blocked host/);
    await expect(assertPublicUrl("http://[::1]/")).rejects.toThrow(/Blocked host/);
    await expect(assertPublicUrl("http://service.internal/")).rejects.toThrow(/Blocked host/);
    await expect(assertPublicUrl("not a url")).rejects.toThrow(/Invalid URL/);
  });

  it("blocks hostnames resolving to private addresses (DNS rebinding shape)", async () => {
    const evilLookup = async () => [{ address: "93.184.216.34" }, { address: "10.0.0.1" }];
    await expect(assertPublicUrl("https://evil.example/", evilLookup)).rejects.toThrow(/resolves to 10\.0\.0\.1/);
  });

  it("allows public hostnames and public IP literals", async () => {
    await expect(assertPublicUrl("https://example.com/page", publicLookup)).resolves.toBeInstanceOf(URL);
    await expect(assertPublicUrl("https://93.184.216.34/page")).resolves.toBeInstanceOf(URL);
  });
});

describe("fetchHtml", () => {
  const htmlResponse = (body: string, init: ResponseInit = {}) =>
    new Response(body, { status: 200, headers: { "content-type": "text/html; charset=utf-8" }, ...init });

  it("fetches and returns HTML", async () => {
    const fetchImpl = (async () => htmlResponse("<html></html>")) as typeof fetch;
    const result = await fetchHtml("https://example.com/", { fetchImpl, lookupImpl: publicLookup });
    expect(result.html).toBe("<html></html>");
    expect(result.url).toBe("https://example.com/");
  });

  it("re-validates redirect targets and blocks redirect-to-private", async () => {
    const fetchImpl = (async () =>
      new Response(null, { status: 302, headers: { location: "http://127.0.0.1/admin" } })) as typeof fetch;
    await expect(
      fetchHtml("https://example.com/", { fetchImpl, lookupImpl: publicLookup }),
    ).rejects.toThrow(/Blocked host/);
  });

  it("rejects non-HTML content types", async () => {
    const fetchImpl = (async () =>
      new Response("{}", { status: 200, headers: { "content-type": "application/json" } })) as typeof fetch;
    await expect(
      fetchHtml("https://example.com/", { fetchImpl, lookupImpl: publicLookup }),
    ).rejects.toThrow(/non-HTML/);
  });

  it("enforces the response size cap while streaming", async () => {
    const fetchImpl = (async () => htmlResponse("x".repeat(5000))) as typeof fetch;
    await expect(
      fetchHtml("https://example.com/", { fetchImpl, lookupImpl: publicLookup, maxBytes: 1000 }),
    ).rejects.toThrow(/too large/);
  });

  it("surfaces HTTP errors", async () => {
    const fetchImpl = (async () => htmlResponse("nope", { status: 404 })) as typeof fetch;
    await expect(
      fetchHtml("https://example.com/", { fetchImpl, lookupImpl: publicLookup }),
    ).rejects.toThrow(/HTTP 404/);
  });
});
