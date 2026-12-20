import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

test('frontend taxonomy mirrors backend taxonomy exactly', () => {
  const a = fs.readFileSync(new URL('../src/taxonomy.ts', import.meta.url), 'utf8');
  const b = fs.readFileSync(new URL('../../frontend/src/lib/taxonomy.ts', import.meta.url), 'utf8');
  assert.equal(b, a, 'Copy backend/src/taxonomy.ts to frontend/src/lib/taxonomy.ts');
});
