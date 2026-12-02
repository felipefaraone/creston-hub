import { expect, test, type Page } from '@playwright/test';

// Sign in with a 6 digit code (decision L1). Supabase is simulated here: the build used by these
// tests points at a test address that never exists, and every call to it is answered below.
// The database side (who is invited, who gets a login) is tested in supabase/tests.

const SUPABASE = 'https://test-project.supabase.test';
const USER_ID = '20000000-0000-4000-8000-000000000001';

// A session shaped like Supabase's. Built at run time so no token-like text sits in the repository.
function fakeSession() {
  const enc = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 3600;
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

async function simulateSupabase(
  page: Page,
  opts: { invited?: boolean; codeOk?: boolean; account?: object | null | 'offline' },
) {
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
            json: [opts.account ?? { kind: 'resident', person: { full_name: 'Ana Test', nickname: null } }],
          }),
  );
  await page.route(`${SUPABASE}/auth/v1/logout**`, (route) => route.fulfill({ status: 204 }));
}

test('an invited resident signs in with the code from her email', async ({ page }) => {
  await simulateSupabase(page, {});
  await page.goto('/');
  await page.getByLabel('Your email').fill('  Ana@Example.TEST ');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await expect(page.getByText('ana@example.test')).toBeVisible();
  await page.getByLabel('Code').fill('123 456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, Ana Test' })).toBeVisible();
  await expect(page.getByText('Resident', { exact: true })).toBeVisible();
});

test('someone not invited is told to ask the office', async ({ page }) => {
  await simulateSupabase(page, { invited: false });
  await page.goto('/');
  await page.getByLabel('Your email').fill('stranger@example.test');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByRole('alert')).toHaveText(
    'This email has not been invited to Creston Hub. Please ask the office.',
  );
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('a wrong or expired code is explained in plain words', async ({ page }) => {
  await simulateSupabase(page, { codeOk: false });
  await page.goto('/');
  await page.getByLabel('Your email').fill('ana@example.test');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill('000000');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('alert')).toContainText('wrong or has expired');
});

test('a mistyped email is caught before anything is sent', async ({ page }) => {
  let sent = false;
  await page.route(`${SUPABASE}/auth/v1/otp**`, (route) => {
    sent = true;
    return route.fulfill({ status: 200, json: {} });
  });
  await page.goto('/');
  await page.getByLabel('Your email').fill('ana@example');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await expect(page.getByRole('alert')).toContainText('full email address');
  expect(sent).toBe(false);
});

test('the sign in button waits for all 6 digits', async ({ page }) => {
  await simulateSupabase(page, {});
  await page.goto('/');
  await page.getByLabel('Your email').fill('ana@example.test');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill('12345');
  await expect(page.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  await expect(page.getByRole('button', { name: /New code in/ })).toBeDisabled();
});

test('someone whose access has ended sees that, and can sign out', async ({ page }) => {
  await simulateSupabase(page, { account: null });
  await page.goto('/');
  await page.getByLabel('Your email').fill('left@example.test');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'No access' })).toBeVisible();
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
});

test('the committee login is greeted as the House Committee', async ({ page }) => {
  await simulateSupabase(page, { account: { kind: 'committee', person: null } });
  await page.goto('/');
  await page.getByLabel('Your email').fill('committee@example.test');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, House Committee' })).toBeVisible();
});

test('a connection problem after sign in offers to try again, never "no access"', async ({ page }) => {
  test.setTimeout(60_000);
  await simulateSupabase(page, { account: 'offline' });
  await page.goto('/');
  await page.getByLabel('Your email').fill('ana@example.test');
  await page.getByRole('button', { name: 'Email me a code' }).click();
  await page.getByLabel('Code').fill('123456');
  await page.getByRole('button', { name: 'Sign in' }).click();
  await expect(page.getByRole('heading', { name: 'Cannot connect' })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole('heading', { name: 'No access' })).toHaveCount(0);
  await page.unroute(`${SUPABASE}/rest/v1/accounts**`);
  await page.route(`${SUPABASE}/rest/v1/accounts**`, (route) =>
    route.fulfill({
      status: 200,
      json: [{ kind: 'resident', person: { full_name: 'Ana Test', nickname: null } }],
    }),
  );
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'Hello, Ana Test' })).toBeVisible();
});
