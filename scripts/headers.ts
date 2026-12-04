/* Security headers for the app (M5, doc 05 §5: HTTPS only, HSTS). Cloudflare applies them from a
   `_headers` file in the built site; the local preview server, which the browser tests run
   against, sends the same ones, so a rule that breaks the app fails a test before it ships.

   The only other origin the app talks to is its Supabase project (data, photos). Nothing else:
   no fonts, scripts or trackers from anyone else (doc 05). */

export function securityHeaders(supabaseUrl: string | undefined): Record<string, string> {
  const supabase = (() => {
    try {
      return supabaseUrl ? new URL(supabaseUrl).origin : '';
    } catch {
      return '';
    }
  })();
  const csp = [
    "default-src 'self'",
    "script-src 'self'",
    // React sets a few style attributes (sizes, colours); no style sheets from elsewhere.
    "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: ${supabase}`.trim(),
    `connect-src 'self' ${supabase}`.trim(),
    "font-src 'self'",
    "manifest-src 'self'",
    "worker-src 'self'",
    "object-src 'none'",
    "base-uri 'none'",
    "form-action 'self'",
    "frame-ancestors 'none'",
  ].join('; ');
  return {
    'Content-Security-Policy': csp,
    'Strict-Transport-Security': 'max-age=31536000',
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'DENY',
    'Referrer-Policy': 'same-origin',
    'Permissions-Policy': 'camera=(), microphone=(), geolocation=(), payment=(), usb=()',
    // A private app for members: not for search engines.
    'X-Robots-Tag': 'noindex, nofollow',
  };
}

/** The `_headers` file Cloudflare reads: every address gets every header. */
export function headersFile(supabaseUrl: string | undefined): string {
  const h = securityHeaders(supabaseUrl);
  return `/*\n${Object.entries(h)
    .map(([k, v]) => `  ${k}: ${v}`)
    .join('\n')}\n`;
}

/** Reads back the `_headers` file of a build, so the preview sends exactly what Cloudflare will. */
export function parseHeadersFile(text: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of text.split('\n')) {
    const m = /^\s+([A-Za-z-]+):\s*(.*)$/.exec(line);
    if (m?.[1] && m[2] !== undefined) out[m[1]] = m[2];
  }
  return out;
}
