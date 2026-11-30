import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';
import { decide } from '../.claude/hooks/protect-acceptance.mjs';

const ROOT = '/repo';
const refused = (input, unlocked = false) =>
  decide({ cwd: ROOT, ...input }, ROOT, unlocked) !== null;
const edit = (file_path, tool_name = 'Edit', extra = {}) => ({
  tool_name,
  tool_input: { file_path },
  ...extra,
});
const bash = (command, extra = {}) => ({ tool_name: 'Bash', tool_input: { command }, ...extra });

describe('acceptance test hook', () => {
  it('refuses Edit, Write and MultiEdit on acceptance tests, however the path is written', () => {
    for (const tool of ['Edit', 'Write', 'MultiEdit']) {
      assert.ok(refused(edit('apps/api/test/acceptance/F-01-x.int-spec.ts', tool)));
      assert.ok(refused(edit('/repo/e2e/acceptance/F-01-x.spec.ts', tool)));
      assert.ok(refused(edit('./e2e/acceptance/F-01-x.spec.ts', tool)));
      assert.ok(refused(edit('e2e/../e2e/acceptance/F-01-x.spec.ts', tool)));
      assert.ok(refused(edit('acceptance/F-01-x.spec.ts', tool, { cwd: '/repo/e2e' })));
    }
  });

  it('allows everything else, including running the tests with redirections', () => {
    assert.ok(!refused(edit('apps/api/src/lives/lives.service.ts')));
    assert.ok(!refused(edit('apps/api/test/lives.int-spec.ts')));
    assert.ok(!refused(edit('e2e/journeys/booking.spec.ts')));
    assert.ok(!refused(edit('/repo/apps/api/test/acceptance-helpers.ts')));
    for (const cmd of [
      'pnpm --filter @bovann/api test test/acceptance',
      'cat e2e/acceptance/F-01-x.spec.ts',
      'npx playwright test e2e/acceptance/F-01.spec.ts 2>&1 | tail -20',
      'npx playwright test e2e/acceptance/F-01.spec.ts > /tmp/run.log 2>/dev/null',
      'pnpm test test/acceptance 2>&1 | tee /tmp/out.log',
    ]) {
      assert.ok(!refused(bash(cmd)), cmd);
    }
  });

  it('refuses shell commands that change or remove acceptance tests', () => {
    for (const cmd of [
      'sed -i "s/it(/it.skip(/" apps/api/test/acceptance/F-01-x.int-spec.ts',
      'rm e2e/acceptance/F-01-x.spec.ts',
      'cd e2e && rm acceptance/x.spec.ts',
      'echo "" > e2e/acceptance/F-01-x.spec.ts',
      'echo x | tee e2e/acceptance/F-01-x.spec.ts',
      'git checkout main -- apps/api/test/acceptance',
      'mv e2e/acceptance/a.spec.ts /tmp/',
      "node -e \"require('fs').writeFileSync('e2e/acceptance/a.spec.ts','')\"",
    ]) {
      assert.ok(refused(bash(cmd)), cmd);
    }
  });

  it('protects the unlock marker: only the unlock command may switch it', () => {
    assert.ok(refused(edit('.claude/state/acceptance-unlocked', 'Write')));
    assert.ok(refused(bash('touch .claude/state/acceptance-unlocked')));
    assert.ok(refused(bash('echo 1 > .claude/state/acceptance-unlocked')));
    assert.ok(refused(bash('rm -f .claude/state/acceptance-unlocked'), true));
    assert.ok(!refused(bash('node scripts/acceptance-unlock.mjs on')));
    assert.ok(!refused(bash('node scripts/acceptance-unlock.mjs off'), true));
  });

  it('allows writing acceptance tests while unlocked (tester phase)', () => {
    assert.ok(!refused(edit('e2e/acceptance/F-01-x.spec.ts', 'Write'), true));
    assert.ok(!refused(bash('rm e2e/acceptance/F-01-x.spec.ts'), true));
  });

  it('is stricter with the coder when Claude Code says which agent is calling', () => {
    const coder = { agent_type: 'coder' };
    assert.ok(refused(edit('e2e/acceptance/F-01-x.spec.ts', 'Write', coder), true));
    assert.ok(refused(edit('docs/PLAN.md', 'Edit', coder)));
    assert.ok(refused(edit('.claude/settings.json', 'Edit', coder)));
    assert.ok(refused(bash('node scripts/acceptance-unlock.mjs on', coder)));
    assert.ok(refused(bash('sed -i s/a/b/ docs/PLAN.md', coder)));
    assert.ok(!refused(edit('apps/api/src/lives/lives.service.ts', 'Edit', coder)));
    assert.ok(!refused(edit('docs/PLAN.md'))); // the architect keeps the plan
  });

  it('as a command: exit 2 when locked, 0 when unlocked, also through a symlink', () => {
    const root = mkdtempSync(join(tmpdir(), 'hook-'));
    const hook = fileURLToPath(new URL('../.claude/hooks/protect-acceptance.mjs', import.meta.url));
    const link = join(root, 'hook-link.mjs');
    symlinkSync(hook, link);
    const run = (path) => {
      try {
        execFileSync('node', [path], {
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
      assert.equal(run(hook), 2);
      assert.equal(run(link), 2);
      mkdirSync(join(root, '.claude/state'), { recursive: true });
      writeFileSync(join(root, '.claude/state/acceptance-unlocked'), '');
      assert.equal(run(hook), 0);
    } finally {
      rmSync(root, { recursive: true, force: true });
    }
  });
});
