import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// CI runs the browser tests inside Playwright's image. If the image and the installed
// @playwright/test differ, the browsers in the image do not match what the tests expect.
describe('CI browser image', () => {
  it('matches the installed Playwright version', () => {
    const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as {
      devDependencies: Record<string, string>;
    };
    const workflow = readFileSync('.github/workflows/ci.yml', 'utf8');
    const tag = /mcr\.microsoft\.com\/playwright:v([0-9.]+)-noble/.exec(workflow)?.[1];
    expect(tag).toBe(pkg.devDependencies['@playwright/test']);
  });
});
