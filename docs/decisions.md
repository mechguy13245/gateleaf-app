# Gateleaf decision ledger

Recorded at **2026-12-19 12:56:31 UTC (18:26:31 Asia/Kolkata)**. The decisions below consolidate existing behavior and the user's current directions. This recording time is not a claim about the exact time each earlier decision was made. All decision dates below are 19 December 2026 unless an entry says otherwise.

**Decision status:** accepted, proposed or superseded. **Implementation status:** implemented, partially implemented, not implemented or operational constraint. Accepted does not mean implemented, tested or deployed. Proposed designs are not commitments. Source links establish existing behavior; a user direction establishes the requested outcome. Keep acceptance requirements separate from completed test evidence.

When changing a decision, add a dated entry or amendment, identify its source and link what it supersedes. Preserve the old rationale. Do not record credentials, private identities or complete conversation transcripts.

## GL-001 — Document-first entry assumption

- **Status:** superseded as the product entry requirement by GL-002. **Implementation:** still present in the current intake.
- **Source:** [README workflow](../README.md), [intake](../src/components/Documents.tsx), [earlier audit follow-up, starting section](traveler-audit.md#starting-and-returning).
- **Decision and rationale:** the original pilot assumed the traveler already had confirmations or dated notes and needed help preparing paperwork. Manual entry and a checklist were offered as alternatives.
- **User consequence:** “Help me plan Japan” reaches an extraction tool that cannot create a plan; an upload-oriented error cannot resolve the actual goal.
- **Acceptance:** retain evidence import as a supported path, but stop treating it as the only meaningful starting task. GL-002 defines the replacement acceptance requirement.
- **Supersession:** only the entry assumption is superseded. Evidence grounding and review in GL-003 remain active.

## GL-002 — Begin Japan planning from one prompt

- **Status:** accepted requirement. **Implementation:** **not implemented**.
- **Source:** user's 19 December request about `http://localhost:3026/`: a prompt to plan Japan gets stuck, uploads are unclear, and starting with one prompt should work. See [current UX audit](ux-audit-2026-12-19.md).
- **Decision and rationale:** starting a trip must not require existing bookings or uploads. The traveler may not yet know dates or other details. The product must recognize that intent and provide useful follow-up rather than an evidence error.
- **User consequence:** a new visitor can begin from an idea and understand the next step. Existing-document review remains available when appropriate.
- **Acceptance:** execute the fresh-user prompt cases in [the product contract](product-contract.md#ux-acceptance-gate), with unknown dates and no documents, using the actual configured provider where the implementation depends on it. No particular visual design or question sequence has been approved.
- **Supersession:** replaces GL-001 as the required entry experience; does not supersede GL-003 or privacy constraints.

## GL-003 — Separate suggested plans from confirmed evidence

- **Status:** accepted. **Implementation:** evidence extraction/review implemented; separation for a future planning feature **not implemented**.
- **Source:** [reader instructions and validation](../src/lib/ai/schema.ts), [README evidence boundary](../README.md#boundaries-and-operations); GL-002 must preserve this existing boundary.
- **Decision and rationale:** the evidence reader quotes and validates supplied facts, leaves unknown fields absent, and does not invent trips, activities or booking details. A future proposed plan must remain visibly distinct from verified or user-confirmed evidence.
- **User consequence:** a generated suggestion cannot silently become a booked hotel, a confirmed date or filing-ready paperwork. Travelers review their own facts and outputs.
- **Acceptance:** preserve existing extraction/grounding regressions; add acceptance that planning suggestions cannot masquerade as bookings or bypass export review. A reviewed label must disclose unresolved conflicts; drafts remain available and identifiable.
- **Supersession:** none. Relaxing the extraction prompt is not an implementation of GL-002.

## GL-004 — Recover in the user's task without losing input

- **Status:** accepted. **Implementation:** partial; existing reader outages retain pending input in the tab and offer manual entry. Planning-specific recovery is **not implemented**.
- **Source:** [reader UI](../src/components/Documents.tsx), [reader regression](../tests/e2e/reader.spec.ts), user's stuck-prompt report and GL-002.
- **Decision and rationale:** distinguish missing information, unsupported intent and service failure. Give a relevant next action, retain the request through retry/recovery, and explain persistence limits before work is lost.
- **User consequence:** the traveler should not retype a request or be told to upload a clearer document when asking for a plan. Existing unconfirmed input still disappears on reload; do not imply that this limitation is fixed.
- **Acceptance:** reproduce failure and retry, recovery to a supported path, navigation and reload behavior with synthetic inputs. Verify the original text survives the supported recovery and that any remaining persistence limit is clear.
- **Supersession:** none; complements GL-002 and GL-006.

## GL-005 — Narrow paperwork applicability and independent submission

- **Status:** accepted. **Implementation:** implemented for the documented route.
- **Source:** [README scope](../README.md#boundaries-and-operations), [traveler scenarios](traveler-tests.md).
- **Decision and rationale:** personalize the checklist only for the documented ordinary Indian passport, self-funded adult tourism route through New Delhi without a guarantor. Rules have cited official sources and a review date; they are not live policy monitoring.
- **User consequence:** other routes need confirmation against the relevant authority. Gateleaf does not book, submit, approve or predict a visa outcome. Starting a plan must not imply universal checklist coverage.
- **Acceptance:** verify scope is understandable before reliance on a checklist; preserve inapplicable-route guidance and source links. Revalidate official requirements before changing rule content.
- **Supersession:** none. GL-002 expands the starting experience, not proven legal or geographic coverage.

## GL-006 — Make guest work and persistence limits explicit

- **Status:** accepted current behavior. **Implementation:** implemented; UX adequacy remains subject to audit.
- **Source:** [README starting and returning](../README.md#pick-up-where-you-left-off), [guest scenarios](../tests/e2e/guest.spec.ts), [persistence scenarios](../tests/e2e/persistence.spec.ts).
- **Decision and rationale:** guests can explore an example, enter known facts and build a checklist. AI evidence review and saved trips require sign-in. Guest changes and unconfirmed notes/files remain in the tab; confirmed signed-in data and supported drafts persist.
- **User consequence:** reload can lose unsaved work. Save status and account requirements must be clear before the traveler relies on persistence.
- **Acceptance:** test a fresh visitor, sign-in with pending work, saved reload, failed save and leave/reload warnings. Do not infer that the current AI sign-in gate is automatically the approved gate for a future first planning response; record that design choice separately.
- **Supersession:** none; GL-004 adds the recovery requirement without claiming persistent prompt drafts already exist.

## GL-007 — Keep raw documents and private material out of storage

- **Status:** accepted. **Implementation:** implemented for the existing reader.
- **Source:** [README privacy and formats](../README.md#boundaries-and-operations), [operations](operations.md), [intake preparation guidance](../src/components/Documents.tsx).
- **Decision and rationale:** keep passport and financial records offline; send only deliberately selected, redacted travel material to the named provider. Raw uploads are processed and discarded. Confirmed facts, excerpts, source filenames and revisions may be retained. Redaction detection is partial.
- **User consequence:** users need to know what to upload, what not to upload, what leaves the browser and what remains saved. A backup contains readable private excerpts and is not an archive of original uploads.
- **Acceptance:** verify pre-upload guidance, actual provider disclosure, redaction review and saved/removed-source behavior. Use fictional data in tests and reports.
- **Supersession:** none. A prompt-first flow is not permission to collect more private documents.

## GL-008 — Local and hosted storage have separate durable boundaries

- **Status:** accepted. **Implementation:** implemented.
- **Source:** [production operations](operations.md#vercel-production), [shared project boundaries](operations.md#shared-project-boundaries), versioned migrations under `supabase/migrations`.
- **Decision and rationale:** local development uses encrypted SQLite; Vercel uses private Postgres through Gateleaf's restricted role, stable encryption key and migration ledger. Missing durable configuration fails closed. Local personal data is never uploaded automatically.
- **User consequence:** a saved hosted trip must survive function restarts and remain isolated from other accounts and products. Losing the encryption key can make existing records unreadable.
- **Acceptance:** use the documented deployment verifier for independent sessions, save/reload, conflicting edits, isolation and cleanup. Preserve keys and backups separately; record the exact served release tested. Do not deploy administrative credentials.
- **Supersession:** replaces the older single-node-only deployment description, not the retained local SQLite option.

## GL-009 — App-specific sessions on shared Google identity

- **Status:** accepted. **Implementation:** implemented.
- **Source:** [shared Auth operations](operations.md#shared-project-boundaries), [Google flow tests](../tests/google-flow.test.ts), [Google browser tests](../tests/e2e/google-auth.spec.ts).
- **Decision and rationale:** use shared Supabase Google authentication with Gateleaf-specific cookies and a separate local application session. Gateleaf logout/deletion does not sign out other apps or delete the shared identity. Existing local alias accounts are not implicitly merged by email.
- **User consequence:** Google work in another product survives Gateleaf logout. Local-password recovery and Google recovery are distinct. Auth must preserve pending guest work and handle cancellation honestly.
- **Acceptance:** verify real Google return, clean callback, reload, cancellation, same-account reauthentication where required and cross-app local logout isolation. Preserve other apps' redirect/provider/template settings during any authorized additive callback change.
- **Supersession:** none. Gateleaf does not implement Supabase email sign-in.

## GL-010 — Share declared progress, keep independent paperwork private

- **Status:** accepted. **Implementation:** implemented.
- **Source:** [README sharing](../README.md#boundaries-and-operations), [collaboration scenarios](../tests/e2e/collaboration.spec.ts), [earlier audit follow-up](traveler-audit.md#travelers-and-shared-progress).
- **Decision and rationale:** a one-use private invitation joins an adult's separate account to a blank personal trip copy. Only the defined title, aliases, organizer role and deliberately shared readiness cross accounts. People managed within one account remain visible to that account.
- **User consequence:** an invite is not a shared editable itinerary or access to someone else's bookings. Explain the empty copy and self-declared completion rather than implying that “complete” is verified approval.
- **Acceptance:** verify invitation context before joining, expired/replaced links, two-account isolation, explicit sharing and truthful progress after incomplete work. Organizer deletion must not delete another adult's private copy.
- **Supersession:** none. Any future shared planning model requires a separate adopted decision.

## GL-011 — Explicit retention and recoverable exports

- **Status:** accepted. **Implementation:** implemented.
- **Source:** [operations retention and recovery](operations.md), [README returning workflow](../README.md#pick-up-where-you-left-off), [retention regressions](../tests/e2e/retention-audit.spec.ts), [intake/backup regressions](../tests/e2e/intake-audit.spec.ts).
- **Decision and rationale:** confirmed trips expire 30 days after a successful save unless the owner chooses a later deletion date. Reads/sign-in do not renew retention. Private backups restore a separate copy and exclude original uploads, sharing and review approvals. No reminder emails are sent.
- **User consequence:** a trip can expire before travel unless intentionally extended; download and restore need clear labels and limits. Local alias recovery requires a saved one-use code; Google recovery stays with Google.
- **Acceptance:** verify visible expiry/extension, backup warning and restore preview, expired open tabs and account-specific recovery. Do not claim that simulated expiry proves every long-running operational condition.
- **Supersession:** none.

## GL-012 — Keep the free plan and distinguish prepared from live

- **Status:** accepted operational constraint. **Implementation:** current release coordination constraint.
- **Source:** user's 19 December choice, “Keep the free plan and wait for the quota reset,” and request for automatic next-day deployment. Recorded at the timestamp above; the earlier message's exact wall-clock time is not asserted.
- **Decision and rationale:** do not purchase an upgrade, switch accounts to evade quota or repeatedly attempt quota-blocked deployments. Coordinate one release continuation after the free quota resets, inspect already-created deployments before retrying, and preserve completed work.
- **User consequence:** committed/pushed code may remain prepared while the hosted app is on an earlier revision. Communicate that difference plainly; queued, building and ready are separate states.
- **Acceptance:** at continuation, verify current main, required checks, existing deployment state, exact ready revision and hosted user journeys. Do not create duplicate schedules or deploy attempts. Consult the active coordinator for current schedule/source state; this ledger is not a live deployment inventory.
- **Supersession:** remains in effect unless the user changes it. This record does not authorize a paid subscription.

## GL-013 — Keep browser work in the background

- **Status:** accepted operational constraint. **Implementation:** required for all ongoing verification.
- **Source:** user's 19 December complaint that browser automation was stealing focus, followed by the explicit background-only instruction. Recorded at the timestamp above; original instruction time not reconstructed.
- **Decision and rationale:** do not activate/focus/relaunch the browser, switch the user's active tab or use foreground UI automation. Use owned background tabs and supported background automation.
- **User consequence:** verification must not interrupt the person's work. If a step needs the user's interaction, explain that in T3 and wait without moving focus.
- **Acceptance:** keep test tabs identifiable, close owned QA tabs after cleanup and preserve the user's tabs/data. A tool limitation is not permission to bring the browser forward.
- **Supersession:** none unless the user explicitly changes the instruction.

## GL-014 — User-goal acceptance is separate from fixture success

- **Status:** accepted. **Implementation:** existing regression suites implemented; fresh-user prompt acceptance is **not implemented; no pass recorded**.
- **Source:** user's request to test as a user; [evaluation limits](evaluation.md#reading-results), [browser coverage limits](extended-evaluation.md#browser-coverage), [pilot protocol](pilot.md), [current audit](ux-audit-2026-12-19.md).
- **Decision and rationale:** fixed fixtures and scripted controls verify their labeled cases. They do not establish that a newcomer can identify a path or complete an unanticipated goal. A study plan is not a completed human study.
- **User consequence:** release reports must describe what actually worked, on which revision, and what remains blocked. Counts alone must not hide a failed first prompt.
- **Acceptance:** follow the [UX acceptance gate](product-contract.md#ux-acceptance-gate), including natural-language goals, live provider where relevant, unknown information, error recovery and actual served revision. Repeat the original observed failure after a fix before closing it.
- **Supersession:** supersedes any inference that passing the earlier 29 regressions or 100 generated journeys means the entire UX is good; does not discard those regressions.

## GL-015 — Explicit AI provider choice

- **Status:** accepted current behavior. **Implementation:** implemented.
- **Source:** [provider setup](../README.md#change-the-ai-provider), [production provider configuration](operations.md#vercel-production).
- **Decision and rationale:** choose the configured AI processor explicitly and do not silently fall back to a different processor.
- **User consequence:** processing disclosure must match reality. Provider failure needs a useful recovery rather than an undisclosed change of processor.
- **Acceptance:** verify the named processor and failure recovery. Any processor fallback requires its own adopted decision and verification.
- **Supersession:** none.

## GL-016 — Distinguish planned subscriptions from available purchases

- **Status:** accepted current behavior. **Implementation:** planned pricing implemented; payment checkout is **not implemented**.
- **Source:** [pricing UI](../src/components/Pricing.tsx), [plan values](../src/lib/pricing.ts).
- **Decision and rationale:** the current Starter $99, Business $499 and Enterprise $999 monthly prices are planned subscriptions; inclusions and checkout availability are not promised as live purchases.
- **User consequence:** displayed prices must not imply that a working purchase or a paid planning capability already exists.
- **Acceptance:** keep planned pricing and payment unavailability visible. New pricing entitlements or billing launch requires its own adopted decision and verification.
- **Supersession:** none.
