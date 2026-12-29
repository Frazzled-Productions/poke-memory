// SHA-256 of the two literal scripts in app/layout.tsx, checked in headers.test.ts.
export const bootHashes = ["'sha256-+LxBOtTVHOjREn4E9AddeqJPNi5y31U5l358x7sH4ec='", "'sha256-962eCQAHcypXaANNH4pgrc3wiWAqIbilfeZuBzeoGfo='"];

// Next generates inline Flight scripts in addition to our two boot scripts.
// next start has no per-response hook, so allow inline elements there only.
export function securityHeaders(path: string, options: { nonce?: string; local?: boolean; dev?: boolean } = {}) {
  const { nonce, local, dev } = options;
  const wasm = path === "/settings/optimiser" || path.startsWith("/fsrs/");
  const script = [
    "'self'", "https://static.cloudflareinsights.com",
    ...(local ? ["'unsafe-inline'"] : bootHashes),
    ...(nonce ? [`'nonce-${nonce}'`] : []),
    ...(dev ? ["'unsafe-eval'"] : wasm ? ["'wasm-unsafe-eval'"] : []),
  ].join(" ");
  const policy = [
    "default-src 'self'", "frame-ancestors 'none'", "object-src 'none'",
    "base-uri 'self'", "form-action 'self'", "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data: blob: https://avatars.githubusercontent.com https://lh3.googleusercontent.com",
    "connect-src 'self' https://cloudflareinsights.com",
    "worker-src 'self' blob:", "media-src 'self' blob: data:",
    // Next takes the first directive beginning with script-src to find the nonce.
    `script-src ${script}`, "script-src-attr 'none'",
  ];
  return {
    "X-Frame-Options": "DENY",
    "X-Content-Type-Options": "nosniff",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    "Strict-Transport-Security": "max-age=31536000; includeSubDomains",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=(), payment=(), usb=()",
    "Content-Security-Policy": policy.join("; "),
  };
}
