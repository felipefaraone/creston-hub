import type { Page, Route } from '@playwright/test';
import { SUPABASE } from './supabase.ts';
import SCHEMA from './schema.json' with { type: 'json' };

// A small stand in for Supabase's data API (PostgREST), for the browser tests of the meals
// screens (G5). It keeps invented rows in memory and answers the reads and writes those screens
// make. It is not the database: the access rules and deadlines are tested in supabase/tests.
// `refuse` lets a test make the database say no, as it does when a meal has closed.

type Row = Record<string, unknown>;

export type FakeDb = {
  tables: Record<string, Row[]>;
  calls: { method: string; path: string; body: unknown }[];
  refuse: ((table: string, method: string, body: unknown) => string | null) | null;
  rpc: Record<string, (args: Row) => unknown>;
  /** Runs after a write, as a database trigger would. */
  after: ((table: string, method: string, rows: Row[]) => void) | null;
};

/* The real database's columns, generated from the migrations (scripts/schema/generate.sh). A
   request that names a column the database does not have is refused here as it is there, so a
   screen asking for one fails its test instead of failing only on staging. */
const COLUMNS = SCHEMA as Record<string, string[]>;
const RESERVED = new Set(['select', 'order', 'limit', 'offset', 'on_conflict', 'columns', 'or', 'and']);

/** The plain column names in a select list: no embeds, aliases, casts or json paths. */
function selected(list: string): string[] {
  const out: string[] = [];
  let depth = 0;
  let cur = '';
  for (const ch of `${list},`) {
    if (ch === '(') depth++;
    if (ch === ')') depth--;
    if (ch === ',' && depth === 0) {
      const t = cur.trim();
      cur = '';
      if (!t || t === '*' || t.includes('(')) continue;
      const name = (t.includes(':') ? t.split(':').pop()! : t).split('::')[0]!.split('->')[0]!.trim();
      if (name) out.push(name);
      continue;
    }
    cur += ch;
  }
  return out;
}

/** The first column a request names that the real table does not have, if any. */
function unknownColumn(table: string, params: URLSearchParams, body: unknown): string | null {
  const known = COLUMNS[table];
  if (!known) return null;
  const names: string[] = [];
  const sel = params.get('select');
  if (sel) names.push(...selected(sel));
  for (const [k, v] of params) {
    if (k === 'order') names.push(...v.split(',').map((o) => o.split('.')[0]!));
    else if (k === 'on_conflict') names.push(...v.split(','));
    else if (!RESERVED.has(k)) names.push(k);
  }
  for (const r of (Array.isArray(body) ? body : body ? [body] : []) as Record<string, unknown>[])
    names.push(...Object.keys(r));
  return names.find((c) => !known.includes(c)) ?? null;
}

let n = 0;
const uuid = () => `90000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;

function matches(row: Row, params: URLSearchParams): boolean {
  for (const [col, expr] of params) {
    if (['select', 'order', 'limit', 'on_conflict', 'columns'].includes(col)) continue;
    const dot = expr.indexOf('.');
    const op = expr.slice(0, dot);
    const val = expr.slice(dot + 1);
    const cell = row[col] === null || row[col] === undefined ? null : String(row[col]);
    if (op === 'eq' && cell !== val) return false;
    if (op === 'neq' && cell === val) return false;
    if (op === 'gte' && (cell === null || cell < val)) return false;
    if (op === 'lte' && (cell === null || cell > val)) return false;
    if (op === 'gt' && (cell === null || cell <= val)) return false;
    if (op === 'lt' && (cell === null || cell >= val)) return false;
    if (op === 'in') {
      const list = val
        .replace(/^\(|\)$/g, '')
        .split(',')
        .map((s) => s.replace(/^"|"$/g, ''));
      if (cell === null || !list.includes(cell)) return false;
    }
    if (op === 'is' && val === 'null' && cell !== null) return false;
  }
  return true;
}

export function fakeDb(tables: Record<string, Row[]>): FakeDb {
  return { tables, calls: [], refuse: null, rpc: {}, after: null };
}

export async function servePostgrest(page: Page, db: FakeDb): Promise<void> {
  await page.route(`${SUPABASE}/rest/v1/**`, async (route: Route) => {
    const req = route.request();
    const url = new URL(req.url());
    const path = url.pathname.replace('/rest/v1/', '');
    const method = req.method();
    // Her own login row is answered by support/supabase.ts; other reads of logins are served here.
    if (path === 'accounts' && url.searchParams.has('id')) return route.fallback();
    const body = req.postData() ? JSON.parse(req.postData()!) : undefined;
    db.calls.push({ method, path, body });

    if (path.startsWith('rpc/')) {
      const name = path.slice(4);
      const refused = db.refuse?.(name, 'RPC', body);
      if (refused) return route.fulfill({ status: 400, json: { code: '23514', message: refused } });
      const fn = db.rpc[name];
      if (!fn) return route.fulfill({ status: 404, json: { message: `no function ${name}` } });
      return route.fulfill({ status: 200, json: fn(body ?? {}) ?? null });
    }

    const params = url.searchParams;
    const missing = unknownColumn(path, params, body);
    if (missing)
      return route.fulfill({
        status: 400,
        json: { code: '42703', message: `column ${path}.${missing} does not exist` },
      });
    const table = (db.tables[path] ??= []);
    const single = (req.headers()['accept'] ?? '').includes('vnd.pgrst.object');
    const wantsRows = (req.headers()['prefer'] ?? '').includes('return=representation');
    const reply = (rows: Row[]) =>
      single
        ? rows[0]
          ? route.fulfill({ status: 200, json: rows[0] })
          : route.fulfill({ status: 406, json: { message: 'no rows' } })
        : route.fulfill({ status: 200, json: rows });

    if (method === 'GET') return reply(table.filter((r) => matches(r, params)));

    const refused = db.refuse?.(path, method, body);
    if (refused) return route.fulfill({ status: 400, json: { code: '23514', message: refused } });

    if (method === 'POST') {
      const incoming = (Array.isArray(body) ? body : [body]) as Row[];
      const conflict = params.get('on_conflict')?.split(',');
      const out: Row[] = [];
      for (const r of incoming) {
        const existing = conflict ? table.find((t) => conflict.every((c) => t[c] === r[c])) : undefined;
        if (existing) {
          Object.assign(existing, r);
          out.push(existing);
        } else {
          const row = { id: uuid(), ...r };
          table.push(row);
          out.push(row);
        }
      }
      return wantsRows ? reply(out) : route.fulfill({ status: 201, body: '' });
    }
    if (method === 'PATCH') {
      const hit = table.filter((r) => matches(r, params));
      hit.forEach((r) => Object.assign(r, body));
      db.after?.(path, method, hit);
      return wantsRows ? reply(hit) : route.fulfill({ status: 204, body: '' });
    }
    if (method === 'DELETE') {
      db.tables[path] = table.filter((r) => !matches(r, params));
      return route.fulfill({ status: 204, body: '' });
    }
    return route.fulfill({ status: 405, body: '' });
  });
}
