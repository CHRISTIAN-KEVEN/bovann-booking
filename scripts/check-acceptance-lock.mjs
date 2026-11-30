#!/usr/bin/env node
/* eslint-disable no-console -- a command-line tool: printing is its job */
// Keeps approved acceptance tests unchanged (see docs/PLAN.md and CLAUDE.md "How we work").
//
//   node scripts/check-acceptance-lock.mjs                   check every locked feature
//   node scripts/check-acceptance-lock.mjs --base origin/main also compare the locks with main's
//                                                             PLAN.md (CI does this on PRs)
//   node scripts/check-acceptance-lock.mjs --hash F-07        print F-07's lock, to record in
//                                                             docs/PLAN.md at checkpoint 1
//
// A feature's lock is a SHA-256 over its acceptance test files (path + content with LF line
// endings, in path order). A content fingerprint, not a commit: it still holds after the branch
// is squash-merged, so a later feature can't quietly change an earlier feature's tests either.
// Comparing with main's PLAN.md closes the remaining gap: a PR can't drop or rewrite a lock that
// main already has, unless Keven labels the PR `tests-change-approved`.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, realpathSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ACCEPTANCE_DIRS = ['apps/api/test/acceptance', 'e2e/acceptance'];
export const STATUSES = ['todo', 'spec', 'tests', 'building', 'review', 'done', 'blocked'];
const LOCKED_STATUSES = ['building', 'review', 'done'];
const START = '<!-- acceptance-lock:start -->';
const END = '<!-- acceptance-lock:end -->';

/** Rows of the plan table: { id, status, files[], lock } (lock may be ''). */
export function parsePlan(markdown) {
  const start = markdown.indexOf(START);
  const end = markdown.indexOf(END);
  if (start < 0 || end < start) throw new Error('docs/PLAN.md: acceptance-lock markers not found');
  const lines = markdown
    .slice(start + START.length, end)
    .split(/\r?\n/)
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
      id: plain(c[iId]),
      // Markdown decoration is ignored: `building`, **Building** and building are the same.
      status: plain(c[iStatus]).toLowerCase(),
      files: [...(c[iTests] ?? '').matchAll(/`([^`]+)`/g)].map((m) => m[1].trim()),
      lock: ((c[iLock] ?? '').match(/[0-9a-f]{16,64}/) ?? [''])[0],
    };
  });
}

function plain(cell = '') {
  return cell.replace(/[`*_]/g, '').trim();
}

function cells(line) {
  // Split on table pipes, not on escaped ones (`\|`) inside a cell.
  return line
    .replace(/^\||\|$/g, '')
    .split(/(?<!\\)\|/)
    .map((c) => c.trim().replace(/\\\|/g, '|'));
}

/** SHA-256 (first 16 hex characters) over the files' paths and contents, in path order. */
export function lockOf(root, files) {
  const hash = createHash('sha256');
  for (const file of [...files].sort()) {
    // LF only, so a lock computed on Windows (CRLF checkout) matches CI.
    const content = readFileSync(join(root, file), 'utf8').replace(/\r\n/g, '\n');
    hash.update(`${file}\0${content}\0`);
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
  return found.filter((f) => !/(^|\/)(README\.md|\.gitkeep)$/.test(f));
}

/**
 * Problems that must fail CI. `basePlan` (main's PLAN.md), when given, adds the rule that a
 * lock main already has can't be removed or changed without `changeApproved`.
 */
export function check(root, planMarkdown, { basePlan, changeApproved = false } = {}) {
  const rows = parsePlan(planMarkdown);
  const errors = [];
  const notices = [];
  const listed = new Set();
  const seen = new Set();
  for (const row of rows) {
    if (!row.id) errors.push('docs/PLAN.md: a row has no ID');
    if (seen.has(row.id)) errors.push(`${row.id}: appears twice in docs/PLAN.md`);
    seen.add(row.id);
    row.files.forEach((f) => listed.add(f));
    if (!STATUSES.includes(row.status)) {
      errors.push(
        `${row.id}: unknown status "${row.status}" (expected one of: ${STATUSES.join(', ')})`,
      );
      continue;
    }
    for (const file of row.files) {
      if (!ACCEPTANCE_DIRS.some((d) => file.startsWith(`${d}/`))) {
        errors.push(
          `${row.id}: ${file} is not in an acceptance folder (${ACCEPTANCE_DIRS.join(', ')})`,
        );
      }
    }
    if (!row.lock) {
      if (LOCKED_STATUSES.includes(row.status)) {
        errors.push(`${row.id}: status "${row.status}" but no lock: its tests were never approved`);
      }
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
    if (!listed.has(file)) {
      errors.push(
        `${file} is not listed under any feature in docs/PLAN.md (Acceptance tests column)`,
      );
    }
  }
  if (basePlan) {
    const current = new Map(rows.map((r) => [r.id, r]));
    for (const before of parsePlan(basePlan).filter((r) => r.lock)) {
      const now = current.get(before.id);
      const change = !now
        ? `${before.id}: its row was removed from docs/PLAN.md`
        : now.lock !== before.lock
          ? `${before.id}: its lock changed from ${before.lock} to ${now.lock || '(none)'}`
          : now.files.join() !== before.files.join()
            ? `${before.id}: its list of acceptance tests changed`
            : null;
      if (!change) continue;
      if (changeApproved)
        notices.push(`${change} (approved by Keven: label tests-change-approved)`);
      else {
        errors.push(
          `${change} compared with main. Approved tests change only with Keven's approval: ` +
            'he adds the label tests-change-approved to the pull request.',
        );
      }
    }
  }
  return { rows, errors, notices };
}

function planAt(root, ref) {
  try {
    return execFileSync('git', ['show', `${ref}:docs/PLAN.md`], {
      cwd: root,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
    });
  } catch {
    return null; // no PLAN.md on that ref yet: nothing to compare
  }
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
  const baseRef = args[0] === '--base' ? args[1] : null;
  const basePlan = baseRef ? planAt(root, baseRef) : null;
  const changeApproved = process.env.ACCEPTANCE_CHANGE_APPROVED === 'true';
  const { rows, errors, notices } = check(root, plan, { basePlan, changeApproved });
  notices.forEach((n) => console.log(`notice: ${n}`));
  if (errors.length) {
    errors.forEach((e) => console.error(`error: ${e}`));
    process.exit(1);
  }
  const locked = rows.filter((r) => r.lock).length;
  const compared = basePlan ? ` and compared with ${baseRef}` : '';
  console.log(`Acceptance tests: ${locked} approved feature(s) checked${compared}, all unchanged.`);
}

function isMain() {
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1] ?? '');
  } catch {
    return false;
  }
}

if (isMain()) {
  try {
    main();
  } catch (e) {
    console.error(`error: ${e.message}`);
    process.exit(1);
  }
}
