#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool: printing is its job */
// Architect only: unlock acceptance tests for the tester (step 2 of a feature), then lock again.
//   node scripts/acceptance-unlock.mjs on    before asking the tester to write a feature's tests
//   node scripts/acceptance-unlock.mjs off   right after, before the coder starts
// The Claude Code hook (.claude/hooks/protect-acceptance.mjs) refuses any other way of creating
// or removing the marker. Approved tests stay protected by CI whatever the marker says.
import { existsSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('..', import.meta.url));
const marker = join(root, '.claude/state/acceptance-unlocked');
const mode = process.argv[2];

if (mode === 'on') {
  mkdirSync(dirname(marker), { recursive: true });
  writeFileSync(marker, `unlocked ${new Date().toISOString()}\n`);
  console.log(
    'Acceptance tests UNLOCKED for the tester. Run `node scripts/acceptance-unlock.mjs off` when done.',
  );
} else if (mode === 'off') {
  rmSync(marker, { force: true });
  console.log('Acceptance tests locked.');
} else {
  console.error(
    `Usage: node scripts/acceptance-unlock.mjs on|off (now: ${existsSync(marker) ? 'unlocked' : 'locked'})`,
  );
  process.exit(1);
}
