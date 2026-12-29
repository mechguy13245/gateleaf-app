<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->

## Gateleaf product context and decision memory

Before changing product behavior, read [the documentation index](docs/README.md), [the product contract](docs/product-contract.md), and [the decision ledger](docs/decisions.md). Read the relevant audit and operations sections for the task. Preserve the generated Next.js blocks above.

- Treat current user instructions as authoritative. If an accepted decision changes, record the new decision and the decision it supersedes; do not silently erase the earlier rationale.
- Record consequential product, UX, privacy, storage, authentication, release and testing decisions in `docs/decisions.md` as part of the change. Include the date, source, rationale, user consequence, implementation status, acceptance evidence and supersession. A suggestion is **proposed** until adopted; an accepted requirement is not proof of implementation.
- Start an audit with the user's goal, including a first visit with no bookings or documents. Do not substitute clicking known controls or loading the example for completing that goal. Follow [the UX acceptance gate](docs/product-contract.md#ux-acceptance-gate).
- Read the latest 19 December GL-026–GL-030 amendments first. The user rejected the generic first-week result and static loader after the earlier prompt-first release passed its narrower local checks. The replacement extracts supplied context, asks missing timing/duration/companions one question at a time, and shows an editable brief before **Build my Japan plan**. Flexible/unsure answers are valid; supplied details must not be invented or requested again. GL-030 closes local browser/live-provider acceptance and the localhost 3026 refresh in `docs/context-first-planning-2026-12-19.md`; hosted acceptance remains separate. GL-017–GL-025 remain historical evidence for the earlier flow.
- Preserve the full stated trip length even though each generated outline covers at most 21 days. Entered starting cities are not detected locations, and rotating loader messages are not proof of searches, backend milestones or completion. Carry eligible context through existing recovery/privacy/account boundaries. Keep provisional plans and explicit draft-schedule conversion separate from confirmed evidence; do not close a UX finding with copy or fixture counts alone.
- Record the served revision separately from the working-tree revision and production revision. Passing fixture tests, an HTTP 200, a successful build or a deployment does not establish good UX.
- Keep browser verification in the background. Do not activate, focus, relaunch or switch the user's browser. Respect the user's keep-free-plan release constraint; do not upgrade billing or bypass deployment quotas. See decisions GL-012 and GL-013 for the recorded scope and date.
- Keep credentials, personal documents and private account data out of tracked documentation. Use synthetic examples and sanitized evidence. Keep unresolved findings visible when handing work to another agent.

## Payments

Read the [payments engineering handoff](docs/payments/README.md), the [Dodo regression history](docs/payments/dodo-history.md), and the [gateway acceptance checklist](docs/payments/gateway-acceptance.md) before changing checkout, billing, or a provider adapter. Keep the shared payments core and these references synchronized across VidLash, Gateleaf, and Siftwake.
