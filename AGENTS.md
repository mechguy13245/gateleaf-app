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
- Prompt-first Japan planning is implemented in the current working source; final acceptance and production publication are separate states. Read the 19 December GL-017–GL-024 amendments before relying on the original not-implemented records. Keep provisional plans and explicit draft-schedule conversion separate from confirmed evidence. Preserve guest planning, contextual recovery, private draft/account boundaries and the evidence reader's no-invention rule; do not close a UX finding with copy or fixture counts alone.
- Record the served revision separately from the working-tree revision and production revision. Passing fixture tests, an HTTP 200, a successful build or a deployment does not establish good UX.
- Keep browser verification in the background. Do not activate, focus, relaunch or switch the user's browser. Respect the user's keep-free-plan release constraint; do not upgrade billing or bypass deployment quotas. See decisions GL-012 and GL-013 for the recorded scope and date.
- Keep credentials, personal documents and private account data out of tracked documentation. Use synthetic examples and sanitized evidence. Keep unresolved findings visible when handing work to another agent.
