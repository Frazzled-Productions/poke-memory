import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { expect, it } from "vitest";
import { bootHashes, securityHeaders } from "./headers";

it("keeps the two literal boot hashes in step with the layout", () => {
  const layout = readFileSync("app/layout.tsx", "utf8");
  const scripts = [...layout.matchAll(/__html: `([^`]+)`/g)];
  expect(scripts.map(([, source]) => {
    const hash = createHash("sha256").update(source.replaceAll("\\\\", "\\")).digest("base64");
    return `'sha256-${hash}'`;
  })).toEqual(bootHashes);
});

it.each(["/", "/api/auth/get-session", "/api/sync", "/settings/optimiser", "/fsrs/worker.js"])(
  "sets six headers on %s and limits wasm to the optimiser and its workers", (path) => {
    const headers = securityHeaders(path, { nonce: "test" });
    expect(Object.keys(headers)).toHaveLength(6);
    expect(headers["X-Frame-Options"]).toBe("DENY");
    expect(headers["X-Content-Type-Options"]).toBe("nosniff");
    const policy = headers["Content-Security-Policy"];
    expect(policy).toContain("frame-ancestors 'none'");
    expect(policy).toContain("'nonce-test'");
    expect(policy.split("script-src ").at(-1)).not.toContain("'unsafe-inline'");
    expect(policy.includes("'wasm-unsafe-eval'")).toBe(path.includes("optimiser") || path.includes("fsrs"));
  },
);

it("mirrors the static policy including the optimiser worker's Wasm permission", () => {
  const rules = readFileSync("public/_headers", "utf8").split("\n/*\n")[1];
  for (const [key, value] of Object.entries(securityHeaders("/fsrs/"))) {
    expect(rules).toContain(`  ${key}: ${value}\n`);
  }
});

it("redirects badge cache-busters before opening a database", async () => {
  const { GET } = await import("@/app/api/stats/users/route");
  const response = await GET(new Request("https://pokememory.com/api/stats/users?x=1"));
  expect(response.status).toBe(308);
  expect(response.headers.get("location")).toBe("https://pokememory.com/api/stats/users");
});

it("lets the installed Next renderer find the Worker nonce", async () => {
  const { getScriptNonceFromHeader } = await import("next/dist/server/app-render/get-script-nonce-from-header");
  const policy = securityHeaders("/", { nonce: "fresh-123" })["Content-Security-Policy"];
  expect(getScriptNonceFromHeader(policy)).toBe("fresh-123");
});
