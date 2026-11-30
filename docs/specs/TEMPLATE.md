# F-XX — Feature name

_Status: draft | approved (Keven, YYYY-MM-DD) · Batch: B-N · Copy this file to `docs/specs/F-XX-short-name.md`._

The architect writes this with Keven, one question at a time, until every section is concrete. Keven approves it at **checkpoint 1**, together with the acceptance tests written from it. After approval, any change goes back to Keven.

## Problem

Who has the problem, what they do today, why it matters. Two to five sentences.

## Users and roles

Who uses this feature (visitor, customer, seller, staff `STAFF`, administrator `OWNER`) and what each one can do.

## User stories and acceptance criteria

Every criterion must be checkable by a machine: "fast" is not, "the list shows 1 000 lives in under 1 s" is.

- **US-1:** As a _role_, I can _action_ so that _outcome_.
  - **AC-1:** Given _state_, when _action_, then _observable result_.
  - **AC-2:** Given …, when …, then … (failure case)
- **US-2:** …

## Contract

What the tests and the code both rely on. Without it, the tests would have to guess.

- **API:** each endpoint (method, path, who may call it), request fields and rules, response fields, error codes (`HTTP CODE`: when), in the style of `docs/api.md`.
- **Data:** new tables or columns, and the rules the database enforces (unique keys, CHECKs, foreign keys).
- **Screens:** routes, the steps in order, the exact French texts of titles, buttons and messages (English in brackets), and the states: loading, empty, error, success.
- **Mockup:** link to the approved design for every new or changed screen (claude.ai Design artifact, or a screenshot).

## Non-goals

What must **not** be built now, even if it looks related.

## Edge cases and rules

Limits, duplicates, two people at once, time zones (Lomé), money (whole FCFA), languages, permissions, what happens on failure.

## Quality bar

Phone and computer, French and English, accessibility, performance targets if any.

## Open questions

Anything still undecided. The spec is not approved while this list has items.
