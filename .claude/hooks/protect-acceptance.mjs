#!/usr/bin/env node
// Claude Code PreToolUse hook: refuses changes to acceptance tests while they are locked.
// Wired in .claude/settings.json for Edit, Write, MultiEdit, NotebookEdit and Bash.
//
// Acceptance tests may be written only while `.claude/state/acceptance-unlocked` exists: the
// architect creates it before asking the tester to write a feature's tests, and deletes it before
// the coder starts. This is a speed bump during a session; the real guard is the CI check
// (scripts/check-acceptance-lock.mjs) on the approved tests listed in docs/PLAN.md.
//
// Protocol: reads the tool call as JSON on stdin; exit 0 = allow, exit 2 = refuse (stderr is
// shown to the agent).
import { existsSync, readFileSync } from 'node:fs';
import { isAbsolute, join, relative } from 'node:path';

export const PROTECTED = ['apps/api/test/acceptance/', 'e2e/acceptance/'];
export const MARKER = '.claude/state/acceptance-unlocked';

// Shell commands that can change or remove files.
const MUTATING =
  /(^|[;&|\s(])(rm|mv|cp|tee|truncate|dd|install|ln|chmod|unlink)\s|>>?|\bsed\s+(-\w*\s+)*-i|\bperl\s+(-\w*\s+)*-i|\bgit\s+(checkout|restore|rm|mv|reset|stash|apply|am|cherry-pick|revert)\b|\bpatch\b|writeFile|\.write\(/;

function inProtected(path, root) {
  const rel = (isAbsolute(path) ? relative(root, path) : path).split('\\').join('/');
  return PROTECTED.some((p) => rel === p.slice(0, -1) || rel.startsWith(p));
}

/** Returns a refusal message, or null to allow. */
export function decide(input, root, unlocked) {
  if (unlocked) return null;
  const tool = input.tool_name;
  const args = input.tool_input ?? {};
  if (['Edit', 'Write', 'MultiEdit', 'NotebookEdit'].includes(tool)) {
    const path = args.file_path ?? args.notebook_path ?? '';
    if (path && inProtected(path, root)) {
      return `${path} is an acceptance test and acceptance tests are locked. Only the tester writes them, before the code; after Keven's approval only he can change them. If a test looks wrong, stop and report why.`;
    }
    return null;
  }
  if (tool === 'Bash') {
    const command = String(args.command ?? '');
    const touches = PROTECTED.some((p) => command.includes(p.slice(0, -1)));
    if (touches && MUTATING.test(command)) {
      return 'This command would change acceptance tests, which are locked. Only the tester writes them, before the code; after approval only Keven can change them.';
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

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].split('/').pop())) main();
