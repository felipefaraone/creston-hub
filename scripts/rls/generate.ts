// Generates the access tests and the readable access table from supabase/access/matrix.json.
//
//   npm run gen:access
//
// Outputs (committed, never edited by hand):
//   supabase/tests/database/10_access_matrix.test.sql   one test per cell of the matrix
//   supabase/tests/database/<rule>.test.sql             each rule template with the fixture inlined
//   supabase/access/matrix.md                           the table for document 15 part 2
//
// A unit test (generate.test.ts) fails if any output is out of date.
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

type Cell = 'all' | 'own' | 'none' | 'some';
type Op = 'select' | 'add' | 'change' | 'remove';
type Table = {
  label: string;
  owner?: string;
  ownerType?: 'person' | 'account';
  touch: string;
  target?: string;
  insert: string;
} & Record<Op, string>;
type Matrix = { kinds: string[]; tables: Record<string, Table> };

const ROOT = join(import.meta.dirname, '..', '..');
const ACCESS = join(ROOT, 'supabase', 'access');
const TESTS = join(ROOT, 'supabase', 'tests', 'database');
const OPS: Op[] = ['select', 'add', 'change', 'remove'];

// Fixture identities (supabase/access/fixture.sql).
const R1 = '10000000-0000-4000-8000-000000000001';
const R2 = '10000000-0000-4000-8000-000000000002';
const aR2 = '20000000-0000-4000-8000-000000000002';
const ACTOR: Record<string, { account: string; person: string | null; name: string; pos: string }> = {
  resident: { account: '20000000-0000-4000-8000-000000000001', person: R1, name: 'A resident', pos: 'her' },
  admin: {
    account: '20000000-0000-4000-8000-000000000004',
    person: '10000000-0000-4000-8000-000000000004',
    name: 'The office',
    pos: 'its',
  },
  housekeeping: {
    account: '20000000-0000-4000-8000-000000000005',
    person: '10000000-0000-4000-8000-000000000005',
    name: 'Housekeeping',
    pos: 'her',
  },
  cook: {
    account: '20000000-0000-4000-8000-000000000006',
    person: '10000000-0000-4000-8000-000000000006',
    name: 'The cook',
    pos: 'her',
  },
  committee: {
    account: '20000000-0000-4000-8000-000000000007',
    person: null,
    name: 'The committee login',
    pos: 'its',
  },
};
// Unused guest requests: R1's own, and R2's (used for everyone else).
const GUEST_REQUEST = (owner: string) =>
  owner === R1 ? '60000000-0000-4000-8000-000000000008' : '60000000-0000-4000-8000-000000000009';

const VERBS: Record<Exclude<Op, 'select'>, string> = { add: 'add', change: 'change', remove: 'remove' };
const COLUMN_TITLE: Record<string, string> = {
  resident: 'Resident',
  admin: 'Office (admin)',
  housekeeping: 'Housekeeping',
  cook: 'Cook',
  committee: 'Committee login',
};

const sqlText = (s: string) => `'${s.replaceAll("'", "''")}'`;
const dollar = (s: string) => `$stmt$${s}$stmt$`;

function cells(table: Table, op: Op, kinds: string[]): Record<string, Cell> {
  const values = table[op].trim().split(/\s+/);
  if (values.length !== kinds.length) throw new Error(`${table.label}: ${op} needs ${kinds.length} cells`);
  const out: Record<string, Cell> = {};
  kinds.forEach((k, i) => {
    const v = values[i] as Cell;
    if (!['all', 'own', 'none', 'some'].includes(v)) throw new Error(`${table.label}: bad cell ${v}`);
    out[k] = v;
  });
  return out;
}

function meFor(t: Table, kind: string): string | null {
  const a = ACTOR[kind]!;
  if (!t.ownerType) return null;
  return t.ownerType === 'person' ? a.person : a.account;
}
const otherFor = (t: Table) => (t.ownerType === 'person' ? R2 : aR2);

function insertFor(t: Table, kind: string, owner: string | null): string {
  const o = owner ?? otherFor(t);
  return t.insert
    .replaceAll('{owner}', o)
    .replaceAll('{me_account}', ACTOR[kind]!.account)
    .replaceAll('{guest_request}', GUEST_REQUEST(o));
}

function filterFor(t: Table, who: string | null): string {
  if (t.owner) return `${t.owner} = '${who ?? otherFor(t)}'`;
  if (!t.target) throw new Error(`${t.label}: needs owner or target`);
  return t.target;
}

function buildMatrixTests(m: Matrix): string {
  const lines: string[] = [];
  let count = 0;
  const is = (actual: string, expected: string, name: string) => {
    count++;
    lines.push(`select is(${actual}, ${expected}, ${sqlText(name)});`);
  };
  const attempt = (kind: string, stmt: string, expect: 'allowed' | 'denied', name: string) =>
    is(`pg_temp.attempt('${ACTOR[kind]!.account}', ${dollar(stmt)})`, `'${expect}'`, name);

  for (const [name, t] of Object.entries(m.tables)) {
    lines.push('', `-- ${name}: ${t.label}`);
    for (const op of OPS) {
      const row = cells(t, op, m.kinds);
      for (const kind of m.kinds) {
        const cell = row[kind]!;
        if (cell === 'some') continue;
        const a = ACTOR[kind]!;
        const me = meFor(t, kind);
        const other = otherFor(t);

        if (op === 'select') {
          const q = (where: string) => `select count(*) from public.${name}${where}`;
          if (cell === 'all')
            is(
              `pg_temp.count_as('${a.account}', ${dollar(q(''))})`,
              `(${q('')})`,
              `${a.name} reads all ${t.label}`,
            );
          if (cell === 'none')
            is(
              `pg_temp.count_as('${a.account}', ${dollar(q(''))})`,
              '0::bigint',
              `${a.name} reads no ${t.label}`,
            );
          if (cell === 'own') {
            const others = me ? ` where ${t.owner} is distinct from '${me}'` : '';
            is(
              `pg_temp.count_as('${a.account}', ${dollar(q(others))})`,
              '0::bigint',
              `${a.name} reads no one else's ${t.label}`,
            );
            if (me) {
              const mine = q(` where ${t.owner} = '${me}'`);
              is(
                `pg_temp.count_as('${a.account}', ${dollar(mine)})`,
                `(${mine})`,
                `${a.name} reads ${a.pos} own ${t.label}`,
              );
            }
          }
          continue;
        }

        const verb = VERBS[op];
        const stmtFor = (who: string | null) =>
          op === 'add'
            ? insertFor(t, kind, who)
            : op === 'change'
              ? `update public.${name} set ${t.touch} = ${t.touch} where ${filterFor(t, who)}`
              : `delete from public.${name} where ${filterFor(t, who)}`;

        if (cell === 'all')
          attempt(kind, stmtFor(t.owner ? other : null), 'allowed', `${a.name} can ${verb} ${t.label}`);
        if (cell === 'none')
          attempt(
            kind,
            stmtFor(t.owner ? (me ?? other) : null),
            'denied',
            `${a.name} cannot ${verb} ${t.label}`,
          );
        if (cell === 'own') {
          if (me) attempt(kind, stmtFor(me), 'allowed', `${a.name} can ${verb} ${a.pos} own ${t.label}`);
          attempt(kind, stmtFor(other), 'denied', `${a.name} cannot ${verb} ${t.label} for someone else`);
        }
      }
    }
  }

  return [
    '-- GENERATED by scripts/rls/generate.ts from supabase/access/matrix.json. Do not edit.',
    '-- One test per cell of the access table (doc 15 part 2). Cells marked "some" are covered',
    '-- by the rule tests generated from supabase/access/rules.',
    'begin;',
    'create extension if not exists pgtap with schema extensions;',
    `select plan(${count});`,
    '',
    readFileSync(join(ACCESS, 'fixture.sql'), 'utf8').trimEnd(),
    ...lines,
    '',
    'select * from finish();',
    'rollback;',
    '',
  ].join('\n');
}

function buildMarkdown(m: Matrix): string {
  const word = (op: Op) => (op === 'select' ? 'read' : op);
  const describe = (t: Table, kind: string) => {
    const parts = OPS.map((op) => {
      const c = cells(t, op, m.kinds)[kind]!;
      if (c === 'none') return null;
      return `${word(op)} ${c === 'some' ? 'by rule' : c}`;
    }).filter(Boolean);
    return parts.length ? parts.join(', ') : 'nothing';
  };
  const head = `| Table | ${m.kinds.map((k) => COLUMN_TITLE[k]).join(' | ')} |`;
  const sep = `|---|${m.kinds.map(() => '---').join('|')}|`;
  const rows = Object.entries(m.tables).map(
    ([name, t]) => `| \`${name}\` (${t.label}) | ${m.kinds.map((k) => describe(t, k)).join(' | ')} |`,
  );
  return [
    '<!-- GENERATED by scripts/rls/generate.ts from supabase/access/matrix.json. Do not edit. -->',
    '',
    'all = every row. own = only her own rows. by rule = depends on the row; see the rule tests.',
    'Every member check also requires the person to be active: someone who has left reads and writes nothing.',
    '',
    head,
    sep,
    ...rows,
    '',
  ].join('\n');
}

export function build(): Record<string, string> {
  const m = JSON.parse(readFileSync(join(ACCESS, 'matrix.json'), 'utf8')) as Matrix;
  const fixture = readFileSync(join(ACCESS, 'fixture.sql'), 'utf8').trimEnd();
  const out: Record<string, string> = {
    [join(TESTS, '10_access_matrix.test.sql')]: buildMatrixTests(m),
    [join(ACCESS, 'matrix.md')]: buildMarkdown(m),
  };
  for (const file of readdirSync(join(ACCESS, 'rules'))
    .filter((f) => f.endsWith('.sql'))
    .sort()) {
    const template = readFileSync(join(ACCESS, 'rules', file), 'utf8');
    if (!template.includes('-- @fixture')) throw new Error(`${file}: missing -- @fixture line`);
    out[join(TESTS, `${basename(file, '.sql')}.test.sql`)] =
      '-- GENERATED from supabase/access/rules/' +
      file +
      ' by scripts/rls/generate.ts. Edit the template.\n' +
      template.replace('-- @fixture', () => fixture);
  }
  return out;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  for (const [path, content] of Object.entries(build())) writeFileSync(path, content);
  console.log('Access tests and table generated.');
}
