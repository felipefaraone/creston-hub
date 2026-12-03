import type { BrowserContext, Page } from '@playwright/test';

// Supabase simulated for browser tests. The build used by the tests points at a test address that
// never exists, and every call to it is answered here. The database side (who is invited, who gets
// a login) is tested in supabase/tests.

export const SUPABASE = 'https://test-project.supabase.test';
const USER_ID = '20000000-0000-4000-8000-000000000001';

// A session shaped like Supabase's. Built at run time so no token-like text sits in the repository.
function fakeSession() {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  // Far in the future, so tests that fix the clock in 2027 still hold a live session.
  const exp = 4_000_000_000;
  const token = [
    enc({ alg: 'HS256', typ: 'JWT' }),
    enc({ sub: USER_ID, exp, role: 'authenticated' }),
    'test',
  ].join('.');
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: 3600,
    expires_at: exp,
    refresh_token: 'test-refresh',
    user: { id: USER_ID, aud: 'authenticated', role: 'authenticated', email: 'ana@example.test' },
  };
}

// Invented people only. The corridor names are invented too.
export const RESIDENT = {
  id: USER_ID,
  kind: 'resident',
  person: {
    id: '30000000-0000-4000-8000-000000000001',
    full_name: 'Ana Test',
    nickname: null,
    corridor: { name: 'North Wing', colour: 'blue' },
  },
};

export async function simulateSupabase(
  page: Page | BrowserContext,
  opts: { invited?: boolean; codeOk?: boolean; account?: object | null | 'offline' },
) {
  // Every other read finds nothing, so screens open empty unless a test serves data
  // (support/postgrest.ts). Registered first, so the routes below take precedence.
  await page.route(`${SUPABASE}/rest/v1/**`, (route) =>
    route.request().method() === 'GET'
      ? route.fulfill({ status: 200, json: [] })
      : route.fulfill({ status: 403, json: {} }),
  );
  await page.route(`${SUPABASE}/auth/v1/otp**`, (route) =>
    opts.invited === false
      ? route.fulfill({
          status: 403,
          json: { code: 403, msg: 'This email has not been invited to Creston Hub. Please ask the office.' },
        })
      : route.fulfill({ status: 200, json: {} }),
  );
  await page.route(`${SUPABASE}/auth/v1/verify**`, (route) =>
    opts.codeOk === false
      ? route.fulfill({
          status: 403,
          json: { code: 403, error_code: 'otp_expired', msg: 'Token has expired or is invalid' },
        })
      : route.fulfill({ status: 200, json: fakeSession() }),
  );
  await page.route(`${SUPABASE}/rest/v1/accounts**`, (route) =>
    opts.account === 'offline'
      ? route.abort('internetdisconnected')
      : opts.account === null
        ? // What the database returns when the rules hide her login row: an empty list.
          route.fulfill({ status: 200, json: [] })
        : route.fulfill({
            status: 200,
            json: [opts.account ?? RESIDENT],
          }),
  );
  await page.route(`${SUPABASE}/auth/v1/logout**`, (route) => route.fulfill({ status: 204 }));
}

/** Opens the app already signed in, as Supabase keeps a session on the device (doc 15 part 4). */
export async function signedIn(page: Page, account: object = RESIDENT): Promise<void> {
  await simulateSupabase(page, { account });
  await page.addInitScript((session) => {
    localStorage.setItem('sb-test-project-auth-token', JSON.stringify(session));
  }, fakeSession());
}
