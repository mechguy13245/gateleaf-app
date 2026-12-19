# Gateleaf documentation

Read these documents before adopting or changing product behavior. This index separates the current implementation, accepted unfinished work, observed problems and test evidence. Current user instructions take precedence; update the decision record when they supersede an earlier choice.

## Read first

1. [Product contract](product-contract.md): prompt-first planning and evidence workflows, their privacy boundaries, and the distinction between local acceptance and hosted publication.
2. [Decision ledger](decisions.md): adopted choices, reasons, implementation status, acceptance requirements and supersession. Read the 19 December implementation amendments first; they update the original not-implemented statements without erasing their rationale.
3. [Current UX audit](ux-audit-2026-12-19.md): the original prompt-first failure, observed user gaps, and closure evidence as verification proceeds. A passing build does not close these findings.
4. [Operations](operations.md): local and hosted storage, provider configuration, account isolation, release verification and recovery.

## Evidence and workflows

| Document | Purpose and limits |
| --- | --- |
| [13-issue acceptance report](ux-fixes-2026-12-19.md) | Coordinator-owned tested build, repeated user goals, final local results and remaining hosted verification. Check its current status before claiming acceptance or release. |
| [Earlier 29-issue follow-up](traveler-audit.md) | Regression expectations for the first audit. Its “arrive without bookings” row checked guidance, not open-ended planning. It is not evidence that all first-use goals work. |
| [Traveler scenarios](traveler-tests.md) | Research-informed fictional examples and the scope of the initial test run. Reported counts belong to that run. |
| [Evaluation guide](evaluation.md) | Fixed evidence-validation and workflow benchmark, scoring and repair procedure. |
| [Extended evaluation](extended-evaluation.md) | Constructed document variations and scripted browser journeys. Keep these distinct from observed human usability results. |
| [Traveler pilot](pilot.md) | Proposed uncoached usability protocol and targets. A protocol is not a completed study. Expand its starting goals using the product contract before running a new study. |
| [Search discovery](search-discovery.md) | Public crawler behavior and private-route indexing boundaries. |
| [Repository README](../README.md) | Setup, current workflows, supported formats and code map. |

The [original full first-time audit](audits/2026-12-19-first-pass.md) is now archived in this repository with its historical status explicit. Its older machine-local artifact links are retained as provenance; the new audit's screenshots use portable repository paths. Carry decisions and current findings into tracked documents rather than relying on an external archive or chat history.

The sibling landing repository contains `docs/desktop.webp`, `docs/mobile.webp` and `docs/artwork.md`. They record visual presentation and illustration prompts; they do not establish acceptance of an onboarding interaction or prove that the app completes a traveler goal.

## Current implementation record

The user authorized fixing all 13 findings on 19 December. The working source now includes a guest Plan entry, provisional outlines and refinement, explicit transfer into a draft schedule, contextual intake recovery, per-tab recovery for planning and notes, account-bound autosave, and mobile schedule/dialog fixes. The [GL-017–GL-024 amendments](decisions.md#19-december-2026-implementation-amendments) record the adopted choices and interim evidence. Local integration and acceptance are complete under GL-025; this documentation is not a claim that the hosted release has changed. The [acceptance report](ux-fixes-2026-12-19.md) owns the exact tested build and final results.

## Updating the record

- Update the product contract when a promise or scope changes. Record the corresponding decision ID and its source in the ledger.
- Keep decision status separate from implementation status. Mark a proposed design as proposed, even if it sounds useful. Mark an accepted requirement unfinished until the behavior and its acceptance evidence exist.
- Record the tested URL, served revision, account state, inputs, observed result and remaining limits in an audit. Distinguish source inspection from browser observation.
- Preserve earlier rationale and link superseding decisions. Do not turn a historical successful test into a claim about a newer build or a broader user goal.
- Keep secrets and personal data out of these files. Document sanitized outcomes and secure configuration names, not credential values.
