import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { decide } from '../.claude/hooks/protect-acceptance.mjs';

const ROOT = '/repo';
const refused = (input, unlocked = false) => decide(input, ROOT, unlocked) !== null;
const edit = (file_path, tool_name = 'Edit') => ({ tool_name, tool_input: { file_path } });
const bash = (command) => ({ tool_name: 'Bash', tool_input: { command } });

describe('acceptance test hook', () => {
  it('refuses Edit, Write and MultiEdit on acceptance tests, relative or absolute paths', () => {
    for (const tool of ['Edit', 'Write', 'MultiEdit']) {
      assert.ok(refused(edit('apps/api/test/acceptance/F-01-x.int-spec.ts', tool)));
      assert.ok(refused(edit('/repo/e2e/acceptance/F-01-x.spec.ts', tool)));
    }
  });

  it('allows everything else', () => {
    assert.ok(!refused(edit('apps/api/src/lives/lives.service.ts')));
    assert.ok(!refused(edit('apps/api/test/lives.int-spec.ts')));
    assert.ok(!refused(edit('e2e/journeys/booking.spec.ts')));
    assert.ok(!refused(edit('/repo/apps/api/test/acceptance-helpers.ts')));
    assert.ok(!refused(bash('pnpm --filter @bovann/api test test/acceptance')));
    assert.ok(!refused(bash('cat e2e/acceptance/F-01-x.spec.ts')));
  });

  it('refuses shell commands that change or remove acceptance tests', () => {
    for (const cmd of [
      'sed -i "s/it(/it.skip(/" apps/api/test/acceptance/F-01-x.int-spec.ts',
      'rm e2e/acceptance/F-01-x.spec.ts',
      'echo "" > e2e/acceptance/F-01-x.spec.ts',
      'git checkout main -- apps/api/test/acceptance',
      'mv e2e/acceptance/a.spec.ts /tmp/',
      "node -e \"require('fs').writeFileSync('e2e/acceptance/a.spec.ts','')\"",
    ]) {
      assert.ok(refused(bash(cmd)), cmd);
    }
  });

  it('allows writing acceptance tests while unlocked (tester phase)', () => {
    assert.ok(!refused(edit('e2e/acceptance/F-01-x.spec.ts', 'Write'), true));
    assert.ok(!refused(bash('rm e2e/acceptance/F-01-x.spec.ts'), true));
  });

  it('as a command: exit 2 with a message when locked, 0 when unlocked', () => {
    const root = mkdtempSync(join(tmpdir(), 'hook-'));
    const hook = fileURLToPath(new URL('../.claude/hooks/protect-acceptance.mjs', import.meta.url));
    const run = () => {
      try {
        execFileSync('node', [hook], {
          input: JSON.stringify(edit('e2e/acceptance/F-01-x.spec.ts', 'Write')),
          env: { ...process.env, CLAUDE_PROJECT_DIR: root },
          stdio: ['pipe', 'pipe', 'pipe'],
        });
        return 0;
      } catch (e) {
        return e.status;
      }
    };
    try {
      assert.equal(run(), 2);
      mkdirSync(join(root, '.claude/state'), { recursive: true });
      writeFileSync(join(root, '.claude/state/acceptance-unlocked'), '');
      assert.equal(run(), 0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
