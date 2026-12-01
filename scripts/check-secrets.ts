// Fails if anything that looks like a Supabase key, a database connection string with a password,
// or a private key is present in the repository. Runs in CI on every push.
// Patterns are assembled from pieces so this file does not match itself.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';

export type Finding = { file: string; line: number; kind: string };

const PATTERNS: { kind: string; re: RegExp }[] = [
  { kind: 'Supabase secret key', re: new RegExp('sb_' + 'secret_[A-Za-z0-9_\\-]{8,}') },
  {
    kind: 'Supabase publishable key (belongs in Cloudflare settings, not the repo)',
    re: new RegExp('sb_' + 'publishable_[A-Za-z0-9_\\-]{8,}'),
  },
  {
    kind: 'JSON web token (legacy anon or service role key)',
    re: new RegExp('ey' + 'J[A-Za-z0-9_\\-]{10,}\\.ey' + 'J[A-Za-z0-9_\\-]{10,}\\.[A-Za-z0-9_\\-]{10,}'),
  },
  {
    kind: 'Database connection string with password',
    re: new RegExp('postgres(?:ql)?://[^\\s:/@]+:[^\\s@]+@', 'i'),
  },
  { kind: 'Private key', re: new RegExp('-----BEGIN [A-Z ]*' + 'PRIVATE KEY-----') },
];

export function scanText(file: string, text: string): Finding[] {
  const findings: Finding[] = [];
  text.split('\n').forEach((content, i) => {
    for (const { kind, re } of PATTERNS) {
      if (re.test(content)) findings.push({ file, line: i + 1, kind });
    }
  });
  return findings;
}

function repositoryFiles(): string[] {
  const out = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
    encoding: 'utf8',
  });
  return out.split('\n').filter((f) => f && f !== 'package-lock.json');
}

function main(): void {
  const findings = repositoryFiles().flatMap((file) => {
    let text: string;
    try {
      text = readFileSync(file, 'utf8');
    } catch {
      return [];
    }
    return scanText(file, text);
  });
  if (findings.length > 0) {
    for (const f of findings) console.error(`${f.file}:${f.line}  ${f.kind}`);
    console.error(
      `\n${findings.length} possible secret(s) found. Remove them and rotate the credential the same day.`,
    );
    process.exit(1);
  }
  console.log('No secrets found in the repository.');
}

if (import.meta.url === `file://${process.argv[1]}`) main();
