#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool: printing is its job */
// Keeps approved acceptance tests unchanged (see docs/PLAN.md and CLAUDE.md "How we work").
//
//   node scripts/check-acceptance-lock.mjs            check every locked feature (CI runs this)
//   node scripts/check-acceptance-lock.mjs --hash F-07 print the lock of F-07's acceptance tests,
//                                                      to record in docs/PLAN.md at approval
//
// A feature's lock is a SHA-256 over its acceptance test files (path + content, in path order).
// A content fingerprint, not a commit: it still holds after the branch is squash-merged, so a
// later feature can't quietly change an earlier feature's tests either.
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ACCEPTANCE_DIRS = ['apps/api/test/acceptance', 'e2e/acceptance'];
const START = '<!-- acceptance-lock:start -->';
const END = '<!-- acceptance-lock:end -->';

/** Rows of the plan table: { id, status, files[], lock } (lock may be ''). */
export function parsePlan(markdown) {
  const start = markdown.indexOf(START);
  const end = markdown.indexOf(END);
  if (start < 0 || end < start) throw new Error('docs/PLAN.md: acceptance-lock markers not found');
  const lines = markdown
    .slice(start + START.length, end)
    .split('\n')
    .map((l) => l.trim())
    .filter((l) => l.startsWith('|'));
  if (lines.length < 2) return [];
  const header = cells(lines[0]).map((h) => h.toLowerCase());
  const col = (name) => {
    const i = header.findIndex((h) => h === name);
    if (i < 0) throw new Error(`docs/PLAN.md: column "${name}" not found`);
    return i;
  };
  const [iId, iStatus, iTests, iLock] = ['id', 'status', 'acceptance tests', 'lock'].map(col);
  return lines.slice(2).map((line) => {
    const c = cells(line);
    return {
      id: c[iId] ?? '',
      status: (c[iStatus] ?? '').toLowerCase(),
      files: [...(c[iTests] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1]),
      lock: ((c[iLock] ?? '').match(/[0-9a-f]{16,64}/) ?? [''])[0],
    };
  });
}

function cells(line) {
  return line
    .replace(/^\||\|$/g, '')
    .split('|')
    .map((c) => c.trim());
}

/** SHA-256 (first 16 hex characters) over the files' paths and contents, in path order. */
export function lockOf(root, files) {
  const hash = createHash('sha256');
  for (const file of [...files].sort()) {
    hash.update(`${file}\0`);
    hash.update(readFileSync(join(root, file)));
    hash.update('\0');
  }
  return hash.digest('hex').slice(0, 16);
}

function listAcceptanceFiles(root) {
  const found = [];
  const walk = (dir) => {
    if (!existsSync(dir)) return;
    for (const name of readdirSync(dir)) {
      const full = join(dir, name);
      if (statSync(full).isDirectory()) walk(full);
      else found.push(relative(root, full).split('\\').join('/'));
    }
  };
  for (const d of ACCEPTANCE_DIRS) walk(join(root, d));
  return found;
}

/** Problems that must fail CI, and warnings. */
export function check(root, planMarkdown) {
  const rows = parsePlan(planMarkdown);
  const errors = [];
  const warnings = [];
  const listed = new Set();
  for (const row of rows) {
    row.files.forEach((f) => listed.add(f));
    for (const file of row.files) {
      if (!ACCEPTANCE_DIRS.some((d) => file.startsWith(`${d}/`))) {
        errors.push(
          `${row.id}: ${file} is not in an acceptance folder (${ACCEPTANCE_DIRS.join(', ')})`,
        );
      }
    }
    const needsLock = ['building', 'review', 'done'].includes(row.status);
    if (!row.lock) {
      if (needsLock)
        errors.push(`${row.id}: status "${row.status}" but no lock: its tests were never approved`);
      continue;
    }
    if (row.files.length === 0) {
      errors.push(`${row.id}: has a lock but lists no acceptance test files`);
      continue;
    }
    const missing = row.files.filter((f) => !existsSync(join(root, f)));
    if (missing.length) {
      errors.push(`${row.id}: approved acceptance test(s) missing: ${missing.join(', ')}`);
      continue;
    }
    const actual = lockOf(root, row.files);
    if (actual !== row.lock) {
      errors.push(
        `${row.id}: acceptance tests changed since Keven approved them (lock ${row.lock}, now ${actual}). ` +
          'Revert the change, or get Keven to approve it and record the new lock in docs/PLAN.md.',
      );
    }
  }
  for (const file of listAcceptanceFiles(root)) {
    if (!listed.has(file) && !file.endsWith('.gitkeep') && !file.endsWith('README.md')) {
      warnings.push(`${file} is not listed under any feature in docs/PLAN.md`);
    }
  }
  return { rows, errors, warnings };
}

function main() {
  const root = fileURLToPath(new URL('..', import.meta.url));
  const plan = readFileSync(join(root, 'docs/PLAN.md'), 'utf8');
  const args = process.argv.slice(2);
  if (args[0] === '--hash') {
    const row = parsePlan(plan).find((r) => r.id === args[1]);
    if (!row) throw new Error(`Feature ${args[1]} not found in docs/PLAN.md`);
    if (!row.files.length) throw new Error(`${args[1]} lists no acceptance test files`);
    console.log(lockOf(root, row.files));
    return;
  }
  const { rows, errors, warnings } = check(root, plan);
  warnings.forEach((w) => console.warn(`warning: ${w}`));
  if (errors.length) {
    errors.forEach((e) => console.error(`error: ${e}`));
    process.exit(1);
  }
  const locked = rows.filter((r) => r.lock).length;
  console.log(`Acceptance tests: ${locked} approved feature(s) checked, all unchanged.`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  try {
    main();
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}
