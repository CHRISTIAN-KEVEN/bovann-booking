# Plan

The architect keeps this file current; Keven approves the features and their tests at checkpoint 1. One row per feature. Specs are in `docs/specs/`; the running log is `docs/progress.md`.

**Status:** `todo` → `spec` (spec written, waiting for Keven) → `tests` (acceptance tests written, waiting for Keven) → `building` (approved: the coder may start) → `review` → `done`, or `blocked` (3 failed attempts or a question for Keven; the reason is in `docs/progress.md`).

**Lock:** when Keven approves a feature's acceptance tests, the architect records their fingerprint here (`node scripts/check-acceptance-lock.mjs --hash F-XX`) and the commit in **Tests approved at**. From then on, CI fails if any listed test file changes or disappears, for as long as the row exists, also after the feature is done. Only Keven can approve a change to a test; the architect then records the new lock and the reason in `docs/progress.md`. A feature can't be `building`, `review` or `done` without a lock.

## Current batch

_None yet. The next batch starts with Keven's next feature._

<!-- acceptance-lock:start -->

| ID  | Feature | Spec | Status | Acceptance tests | Tests approved at | Lock | Attempts |
| --- | ------- | ---- | ------ | ---------------- | ----------------- | ---- | -------- |

<!-- acceptance-lock:end -->

## Done

Features built before this process are listed in `docs/progress.md`.
