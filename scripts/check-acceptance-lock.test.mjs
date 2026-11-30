import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterEach, beforeEach, describe, it } from 'node:test';
import { check, lockOf, parsePlan } from './check-acceptance-lock.mjs';

const API = 'apps/api/test/acceptance/F-01-pass.int-spec.ts';
const E2E = 'e2e/acceptance/F-01-pass.spec.ts';

function plan(rows) {
  return [
    '# Plan',
    '<!-- acceptance-lock:start -->',
    '| ID | Feature | Spec | Status | Acceptance tests | Tests approved at | Lock | Attempts |',
    '| --- | --- | --- | --- | --- | --- | --- | --- |',
    ...rows,
    '<!-- acceptance-lock:end -->',
  ].join('\n');
}

let root;
const write = (file, content) => {
  mkdirSync(dirname(join(root, file)), { recursive: true });
  writeFileSync(join(root, file), content);
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'lock-'));
  write(API, "it('AC-1', () => {});\n");
  write(E2E, "test('AC-2', async () => {});\n");
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const row = (status, lock, files = `\`${API}\`<br>\`${E2E}\``) =>
  `| F-01 | Pass | [spec](specs/F-01.md) | ${status} | ${files} | abc1234 | ${lock} | 0 |`;

describe('parsePlan', () => {
  it('reads id, status, files and lock from the table', () => {
    const [r] = parsePlan(plan([row('building', '0123456789abcdef')]));
    assert.deepEqual(r, {
      id: 'F-01',
      status: 'building',
      files: [API, E2E],
      lock: '0123456789abcdef',
    });
  });

  it('accepts an empty table and refuses a plan without markers', () => {
    assert.deepEqual(parsePlan(plan([])), []);
    assert.throws(() => parsePlan('# Plan'), /markers not found/);
  });
});

describe('check', () => {
  it('passes when approved tests are unchanged', () => {
    const lock = lockOf(root, [API, E2E]);
    assert.deepEqual(check(root, plan([row('building', lock)])).errors, []);
  });

  it('fails when an approved test changes, even after the feature is done', () => {
    for (const status of ['building', 'review', 'done']) {
      const lock = lockOf(root, [API, E2E]);
      write(API, "it.skip('AC-1', () => {});\n");
      const { errors } = check(root, plan([row(status, lock)]));
      assert.match(errors[0], /F-01: acceptance tests changed since Keven approved them/);
      write(API, "it('AC-1', () => {});\n");
    }
  });

  it('fails when an approved test is deleted', () => {
    const lock = lockOf(root, [API, E2E]);
    unlinkSync(join(root, E2E));
    assert.match(check(root, plan([row('building', lock)])).errors[0], /missing: e2e\/acceptance/);
  });

  it('fails when a feature is built without approved tests', () => {
    for (const status of ['building', 'review', 'done']) {
      assert.match(check(root, plan([row(status, '')])).errors[0], /never approved/);
    }
  });

  it('lets tests change freely before approval', () => {
    for (const status of ['todo', 'spec', 'tests', 'blocked']) {
      assert.deepEqual(check(root, plan([row(status, '')])).errors, []);
    }
  });

  it('refuses test files outside the acceptance folders', () => {
    write('apps/api/test/other.int-spec.ts', 'x');
    const files = '`apps/api/test/other.int-spec.ts`';
    const lock = lockOf(root, ['apps/api/test/other.int-spec.ts']);
    assert.match(
      check(root, plan([row('building', lock, files)])).errors[0],
      /not in an acceptance folder/,
    );
  });

  it('fails on acceptance tests that no feature lists (README files excepted)', () => {
    write('e2e/acceptance/F-99-stray.spec.ts', 'x');
    write('e2e/acceptance/README.md', 'x');
    const lock = lockOf(root, [API, E2E]);
    const { errors } = check(root, plan([row('building', lock)]));
    assert.equal(errors.length, 1);
    assert.match(errors[0], /F-99-stray.spec.ts is not listed/);
  });

  it('reads decorated statuses and refuses unknown ones', () => {
    for (const status of ['`building`', '**Building**', '_review_']) {
      assert.match(check(root, plan([row(status, '')])).errors[0], /never approved/, status);
    }
    assert.match(check(root, plan([row('buidling', '')])).errors[0], /unknown status "buidling"/);
  });

  it('gives the same lock for CRLF and LF line endings (Windows checkouts)', () => {
    const lf = lockOf(root, [API, E2E]);
    write(API, "it('AC-1', () => {});\r\n");
    assert.equal(lockOf(root, [API, E2E]), lf);
  });

  it('keeps an escaped pipe inside a cell', () => {
    const [r] = parsePlan(plan([row('spec', '').replace('| Pass |', '| A \\| B |')]));
    assert.equal(r.status, 'spec');
  });

  it('refuses a duplicate feature ID', () => {
    const lock = lockOf(root, [API, E2E]);
    assert.match(
      check(root, plan([row('building', lock), row('building', lock)])).errors[0],
      /twice/,
    );
  });

  it('gives the same lock whatever order the files are listed in', () => {
    assert.equal(lockOf(root, [API, E2E]), lockOf(root, [E2E, API]));
  });
});

describe('compared with main', () => {
  it('refuses removing, changing or emptying a lock that main has, unless Keven approved', () => {
    const lock = lockOf(root, [API, E2E]);
    const base = plan([row('done', lock)]);
    write(API, "it.skip('AC-1', () => {});\n");
    const newLock = lockOf(root, [API, E2E]);
    const cases = {
      removed: plan([]),
      changed: plan([row('done', newLock)]),
      emptied: plan([row('tests', '')]),
    };
    for (const [name, current] of Object.entries(cases)) {
      const blocked = check(root, current, { basePlan: base });
      assert.ok(
        blocked.errors.some((e) => /compared with main/.test(e)),
        name,
      );
      const approved = check(root, current, { basePlan: base, changeApproved: true });
      assert.ok(!approved.errors.some((e) => /compared with main/.test(e)), name);
      assert.ok(approved.notices.length > 0, name);
    }
  });

  it('accepts a new lock that main does not have yet (checkpoint 1 in this PR)', () => {
    const lock = lockOf(root, [API, E2E]);
    assert.deepEqual(check(root, plan([row('building', lock)]), { basePlan: plan([]) }).errors, []);
  });
});
