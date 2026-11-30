# API acceptance tests (locked)

Files `<ID>-<slug>.int-spec.ts`, run with the other integration tests (`pnpm --filter @bovann/api test:integration`). Written by the `tester` agent from an approved spec (`docs/specs/`), before the code exists, through HTTP only. Once Keven approves them they are locked in `docs/PLAN.md`: CI fails if they change, and a Claude Code hook refuses edits. Only Keven can approve a change.
