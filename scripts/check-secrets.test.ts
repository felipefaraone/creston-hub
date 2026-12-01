import { describe, expect, it } from 'vitest';
import { execFileSync } from 'node:child_process';
import { scanText } from './check-secrets.ts';

// Fake values are assembled at runtime so this file never contains a key shaped string.
const fake = (prefix: string) => prefix + 'x'.repeat(24);

describe('secrets', () => {
  it('the repository contains no Supabase keys, database connection strings or private keys', () => {
    const run = () => execFileSync('node', ['scripts/check-secrets.ts'], { encoding: 'utf8', stdio: 'pipe' });
    expect(run).not.toThrow();
  });

  it('the secret check catches a Supabase secret key', () => {
    expect(scanText('x', fake('sb_' + 'secret_'))).toHaveLength(1);
  });

  it('the secret check catches a database connection string with a password', () => {
    expect(
      scanText('x', 'postgresql://' + 'postgres:' + 'hunter2' + '@db.example.com:5432/postgres'),
    ).toHaveLength(1);
  });

  it('the secret check ignores variable names with no value', () => {
    expect(scanText('.env.example', 'VITE_SUPABASE_PUBLISHABLE_KEY=')).toHaveLength(0);
  });

  it('local environment files are ignored by git', () => {
    const ignored = (path: string) => {
      try {
        execFileSync('git', ['check-ignore', '-q', path]);
        return true;
      } catch {
        return false;
      }
    };
    expect(ignored('.env')).toBe(true);
    expect(ignored('.env.local')).toBe(true);
    expect(ignored('.env.production')).toBe(true);
    expect(ignored('.dev.vars')).toBe(true);
    expect(ignored('.env.example')).toBe(false);
  });
});
