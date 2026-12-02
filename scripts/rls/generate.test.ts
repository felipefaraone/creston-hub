import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { build } from './generate.ts';

// The access tests and doc 15's table are generated from supabase/access/matrix.json.
// If someone edits the matrix, a rule template or the fixture without regenerating, CI fails here.
describe('generated access tests', () => {
  for (const [path, content] of Object.entries(build())) {
    it(`${path.split('/').slice(-2).join('/')} is up to date (run npm run gen:access)`, () => {
      expect(readFileSync(path, 'utf8')).toBe(content);
    });
  }
});
