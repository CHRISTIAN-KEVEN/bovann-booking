#!/usr/bin/env node
// Claude Code PreToolUse hook: refuses changes to acceptance tests while they are locked.
// Wired in .claude/settings.json for Edit, Write, MultiEdit, NotebookEdit and Bash.
//
// Acceptance tests may be written only while `.claude/state/acceptance-unlocked` exists. The
// architect switches it with `node scripts/acceptance-unlock.mjs on|off` (the only way allowed:
// the marker itself can't be written, touched or removed directly). This is a speed bump during a
// session; the real guard is the CI check on the approved tests (scripts/check-acceptance-lock.mjs).
//
// If Claude Code passes the calling agent's type (to verify: `agent_type`), the coder gets a
// stricter rule: no acceptance tests even while unlocked, and no changes to the guards themselves
// (.claude/, docs/PLAN.md, the lock scripts).
//
// Protocol: reads the tool call as JSON on stdin; exit 0 = allow, exit 2 = refuse (stderr is
// shown to the agent).
import { existsSync, readFileSync, realpathSync } from 'node:fs';
import { isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const PROTECTED = ['apps/api/test/acceptance/', 'e2e/acceptance/'];
export const MARKER = '.claude/state/acceptance-unlocked';
const CODER_GUARDS = [
  '.claude/',
  'docs/PLAN.md',
  'scripts/check-acceptance-lock.mjs',
  'scripts/acceptance-unlock.mjs',
];
const UNLOCK_COMMAND = /^\s*node\s+(\.\/)?scripts\/acceptance-unlock\.mjs\s+(on|off)\s*$/;

// Commands that can change or remove files.
const MUTATOR =
  /(^|[;&|(]\s*|\s)(rm|rmdir|mv|cp|touch|truncate|dd|install|ln|chmod|unlink|patch)(\s|$)|\bsed\s+(-\w+\s+)*-i|\bperl\s+(-\w+\s+)*-i|\bgit\s+(checkout|restore|rm|mv|reset|stash|apply|am|cherry-pick|revert|clean)\b|writeFile|appendFile|\.write\(|unlinkSync|rmSync/;

/** Repo-relative path with forward slashes, or null if outside the repo. */
function rel(path, root, cwd) {
  const abs = isAbsolute(path) ? path : resolve(cwd, path);
  const r = relative(root, abs).split('\\').join('/');
  return r.startsWith('..') ? null : r;
}

const under = (r, prefixes) =>
  r !== null &&
  prefixes.some((p) => (p.endsWith('/') ? r === p.slice(0, -1) || r.startsWith(p) : r === p));

/** Files a shell command writes to with `>`, `>>` or `tee` (ignoring &1, &2 and /dev/null). */
function writeTargets(command) {
  const targets = [];
  for (const m of command.matchAll(
    /(?<![0-9&])>>?\s*([^\s;&|<>]+)|\d>>?\s*([^\s;&|<>&][^\s;&|<>]*)/g,
  )) {
    const t = m[1] ?? m[2];
    if (t && !t.startsWith('&') && t !== '/dev/null') targets.push(t);
  }
  for (const m of command.matchAll(/\btee\s+((?:-\w+\s+)*)([^\s;&|<>]+)/g)) targets.push(m[2]);
  return targets;
}

/** Returns a refusal message, or null to allow. */
export function decide(input, root, unlocked) {
  const tool = input.tool_name;
  const args = input.tool_input ?? {};
  const cwd = input.cwd ?? root;
  const coder = input.agent_type === 'coder' || input.subagent_type === 'coder';
  const locked = coder || !unlocked;
  const testsMsg =
    'Acceptance tests are locked. Only the tester writes them, before the code; after approval only Keven can change one. If a test looks wrong, stop and report why.';
  const markerMsg = `Use \`node scripts/acceptance-unlock.mjs on|off\` to lock or unlock acceptance tests (architect only).`;
  const guardMsg =
    'The coder may not change the guards (.claude/, docs/PLAN.md, the lock scripts).';

  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const r = rel(args.file_path ?? args.notebook_path ?? '', root, cwd);
    if (r === MARKER) return markerMsg;
    if (locked && under(r, PROTECTED)) return `${r}: ${testsMsg}`;
    if (coder && under(r, CODER_GUARDS)) return guardMsg;
    return null;
  }

  if (tool === 'Bash') {
    const command = String(args.command ?? '');
    if (UNLOCK_COMMAND.test(command)) return coder ? guardMsg : null;
    const targets = writeTargets(command).map((t) => rel(t, root, cwd));
    const mutates = MUTATOR.test(command);
    const mentions = (words) => words.some((w) => command.includes(w));
    if (targets.includes(MARKER) || (mutates && mentions(['acceptance-unlocked'])))
      return markerMsg;
    if (
      locked &&
      (targets.some((t) => under(t, PROTECTED)) ||
        (mutates && /\bacceptance(\/|(?=[\s'";|&)]|$))/.test(command)))
    ) {
      return testsMsg;
    }
    if (
      coder &&
      (targets.some((t) => under(t, CODER_GUARDS)) ||
        (mutates &&
          mentions(['.claude/', 'docs/PLAN.md', 'check-acceptance-lock', 'acceptance-unlock'])))
    ) {
      return guardMsg;
    }
  }
  return null;
}

function main() {
  let input;
  try {
    input = JSON.parse(readFileSync(0, 'utf8') || '{}');
  } catch {
    process.exit(0); // not a tool call we understand: never block by accident
  }
  const root = process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd();
  const reason = decide(input, root, existsSync(join(root, MARKER)));
  if (reason) {
    process.stderr.write(`${reason}\n`);
    process.exit(2);
  }
  process.exit(0);
}

function isMain() {
  try {
    return realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1] ?? '');
  } catch {
    return false;
  }
}

if (isMain()) main();
