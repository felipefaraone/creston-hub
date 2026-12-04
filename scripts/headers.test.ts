import { describe, expect, it } from 'vitest';
import { headersFile, parseHeadersFile, securityHeaders } from './headers.ts';

describe('security headers', () => {
  it('lets the app talk to its own Supabase project and nothing else', () => {
    const csp = securityHeaders('https://abc.supabase.co')['Content-Security-Policy'];
    expect(csp).toContain("connect-src 'self' https://abc.supabase.co");
    expect(csp).toContain("img-src 'self' data: blob: https://abc.supabase.co");
    expect(csp).toContain("script-src 'self';");
    expect(csp).toContain("frame-ancestors 'none'");
    expect(csp).not.toContain('*');
  });
  it('without a Supabase address, only the app itself', () => {
    expect(securityHeaders(undefined)['Content-Security-Policy']).toContain("connect-src 'self';");
  });
  it('writes the file Cloudflare reads, every header under every address', () => {
    const f = headersFile('https://abc.supabase.co');
    expect(f.startsWith('/*\n')).toBe(true);
    expect(f).toContain('  Strict-Transport-Security: max-age=31536000');
    expect(f).toContain('  X-Frame-Options: DENY');
  });
  it('reads the file back exactly as written', () => {
    expect(parseHeadersFile(headersFile('https://abc.supabase.co'))).toEqual(
      securityHeaders('https://abc.supabase.co'),
    );
  });
});
