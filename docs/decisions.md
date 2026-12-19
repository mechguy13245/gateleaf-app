# Gateleaf decision ledger

Recorded at **2026-12-19 12:56:31 UTC (18:26:31 Asia/Kolkata)**. The decisions below consolidate existing behavior and the user's current directions. This recording time is not a claim about the exact time each earlier decision was made. All decision dates below are 19 December 2026 unless an entry says otherwise.

**Decision status:** accepted, proposed or superseded. **Implementation status:** implemented, partially implemented, not implemented or operational constraint. Accepted does not mean implemented, tested or deployed. Proposed designs are not commitments. Source links establish existing behavior; a user direction establishes the requested outcome. Keep acceptance requirements separate from completed test evidence.

When changing a decision, add a dated entry or amendment, identify its source and link what it supersedes. Preserve the old rationale. Do not record credentials, private identities or complete conversation transcripts.

**Later amendment, 19 December 2026:** the user authorized implementing all 13 audit findings. GL-001–GL-016 below retain the original record and rationale; their original implementation statements are historical where the following table identifies an amendment. The current source includes the adopted changes in GL-017–GL-023. GL-024 preserves interim evidence from implementation. The later GL-025 closes local integrated acceptance; hosted publication remains scheduled.

| Original record | Current amendment |
| --- | --- |
| GL-001, GL-002: document-first entry; planning not implemented | GL-017: dedicated guest Plan entry implemented in working source |
| GL-003: planning/evidence separation not implemented | GL-018: provisional outlines and explicit draft-schedule conversion |
| GL-004: planning recovery not implemented | GL-019 and GL-020: task recovery, explicit review continuation and limited draft recovery |
| GL-006, GL-007: guest/pending notes lost on reload; confirmed-data storage only | GL-020 and GL-022: eligible planning/notes recovery and encrypted draft saves with privacy checks; raw uploads remain excluded |
| GL-009: application-local sessions | GL-021 extends account boundaries to pending autosave and recovery |
| GL-014: no first-prompt pass recorded | GL-024 preserves the preliminary result; GL-025 records completed local acceptance |
| GL-015: explicit provider selection | GL-017 reuses that configuration for planning; no fallback introduced |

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

## 19 December 2026 implementation amendments

The source of the following adopted implementation choices is the user's request to fix all 13 findings in [the fresh-user audit](ux-audit-2026-12-19.md). They are implementation decisions taken within that authorization, not separate claims that the user specified each control, limit or storage mechanism. Existing legal scope, sharing, retention, browser-focus and keep-free-plan constraints remain active.

## GL-017 — A guest can start in Plan without bookings

- **Status:** accepted implementation choice. **Implementation:** implemented in working source; final acceptance in progress.
- **Source:** GL-002 and UX-01/02/03/06; [Plan UI](../src/components/Planner.tsx), [planning instructions](../src/lib/ai/planning.ts), [response schema](../src/lib/planning.ts), [API](../src/app/api/plan/route.ts).
- **Decision and rationale:** default new trips to a prompt-first Plan section. A general Japan leisure-trip request is enough; an account, document and exact dates are not prerequisites. Return a useful provisional outline before optional follow-up. The provider is instructed to use a disclosed seven-day assumption when duration is unknown, preserve supplied preferences, and ask at most two non-redundant questions. The schema permits 1–21 consecutive numbered days and no model-generated links. Longer requests must disclose the outline limit. Keep Documents and the paperwork checklist as separately named tasks.
- **User consequence:** the traveler can begin with an idea and refine it. Unknown dates remain unknown. Suggestions are not live travel research, verified prices/availability, bookings or professional advice. Use the existing explicit `AI_PROVIDER` configuration and matching disclosure; never silently switch processors. Guest access uses the existing durable admission limits, bounded requests and cancellation rather than requiring an account for the first response.
- **Acceptance:** repeat the exact no-bookings prompt and varied interests/unknown-date cases through the configured provider; check slow/failing service, Stop, retry and mobile entry. GL-024 records a preliminary result only.
- **Supersession:** implements GL-002 and replaces the still-present document-first entry described in GL-001. Preserves GL-005, GL-007 and GL-015 boundaries.

## GL-018 — Refine the visible outline; convert to a schedule deliberately

- **Status:** accepted implementation choice. **Implementation:** implemented in working source; final integrated regression in progress.
- **Source:** GL-003; [planning request/context](../src/lib/ai/planning.ts), [plan editing](../src/components/Planner.tsx), [draft conversion](../src/lib/planning-draft.ts), [conversion tests](../tests/planning-draft.test.ts).
- **Decision and rationale:** store the outline separately from evidence. Refinement sends the latest visible outline, including saved user edits, with the new preferences; a reference to “day 3” must address that outline. Preserve it during failed/refused refinement. To create dated rows, require an explicit Use these ideas in my schedule action and the traveler's proposed arrival. Refuse to overwrite an existing schedule.
- **User consequence:** conversion creates unreviewed daily activity rows with blank contact/accommodation. Only `draftArrival` and `draftReturn` receive the supplied dates, with manual origins; confirmed flight/stay facts, sources and submitted copies remain unchanged. Plan download is labeled provisional. Normal conflict and reviewed-export checks still apply.
- **Acceptance:** verify preference/context preservation, saved day edits, refusal/retry, proposed dates, existing-schedule protection, blank booking cells and no automatic reviewed PDF. Keep evidence-import regressions passing.
- **Supersession:** implements the previously missing planning/evidence separation in GL-003; its no-invention rule remains unchanged.

## GL-019 — Recover within the intended task and confirm reader continuation

- **Status:** accepted implementation choice. **Implementation:** implemented in working source; integrated intake regressions have interim passes.
- **Source:** UX-02/04/05/08 and GL-004; [Documents](../src/components/Documents.tsx), [Manual](../src/components/Manual.tsx), [intake helpers](../src/lib/intake-recovery.ts), [browser cases](../tests/e2e/intake-recovery.spec.ts).
- **Decision and rationale:** distinguish a planning request from evidence extraction and provider/input failure. Offer planning with the current text when dates or bookings are unknown. Keep manual transcription for known facts. Keep usable files from a mixed selection, preserve the existing queue, and name each rejected file with its remedy, including format, size, duplicate and six-file-limit cases.
- **User consequence:** one bad upload does not erase the valid selection. Signing in to review preserves review intent and shows a focused Continue review control. The traveler checks the pending notes/files before an AI request; sign-in does not silently send them. Missing files after navigation/reload must be selected again. Failed reads/saves retain editable input and offer task-specific recovery.
- **Acceptance:** mixed valid/invalid files, empty manual entry, known evidence, explicit sign-in continuation, cancellation, partial reader failure and retry. Confirm that a planning request is not routed into relaxed evidence extraction.
- **Supersession:** implements the planning-specific recovery left unfinished in GL-004; preserves deliberate provider submission and no-raw-upload storage.

## GL-020 — Recover eligible drafts in the same tab; save privately when signed in

- **Status:** accepted implementation choice. **Implementation:** implemented in working source; final account/reload acceptance in progress.
- **Source:** UX-09, GL-006/007; [browser recovery](../src/lib/draft-recovery.ts), [workspace integration](../src/components/Gateleaf.tsx), [draft tests](../tests/planning-draft.test.ts).
- **Decision and rationale:** retain eligible planning prompts, refinements, outline and unconfirmed note/review-intent state in `sessionStorage`, expiring 24 hours after the latest recovery write. Include the owning account identity, trip identity/revision and section to reject wrong-account, expired or deleted-trip recovery and prefer a newer server copy. Do not cache raw files, confirmed facts, source excerpts or credentials. The fictional example is excluded. Signed-in supported drafts also use the existing encrypted workspace store and normal trip retention.
- **User consequence:** reload can resume these limited drafts in the same tab; it is not a full guest-trip backup or cross-device save. Browser recovery is a readable browser-local copy, not encrypted server storage. Closing/clearing a tab or blocked storage can prevent recovery; show that limitation. Save to an account for durable/cross-device access and wait for Draft saved. Logout/account changes clear recovery appropriately; raw files always require reselection after reload.
- **Acceptance:** no-date and refined draft reload, saved reload, storage failure, expiry, account switch, deleted-trip and newer-revision precedence; prove excluded evidence/files never enter the browser cache.
- **Supersession:** replaces the broad “unconfirmed notes never survive reload” statement in GL-004/006 and extends GL-007's retained-data description to explicitly identified unfinished drafts. Raw-document privacy and normal trip retention are unchanged.

## GL-021 — Bind queued autosave to the owning account and trip

- **Status:** accepted implementation choice. **Implementation:** implemented in working source; final race/isolation verification in progress.
- **Source:** GL-009 and new draft persistence; [writer lifecycle](../src/components/Gateleaf.tsx), [draft writer](../src/lib/drafts.ts), [guard scenarios](../tests/e2e/guards.spec.ts).
- **Decision and rationale:** a draft writer captures its account owner and checks that owner, writer instance and active trip before a save and before accepting its result. Changing account/trip invalidates the old writer's ability to update the current workspace. Keep the existing expected-account request and server authorization checks. Flush pending work or obtain the existing explicit discard decision before destructive navigation/sign-out.
- **User consequence:** an earlier account's pending result cannot replace another account's active draft. Guest sign-in can carry the guest's current work; switching between two existing accounts must not carry private work across them. This does not promise cancellation of a write already authorized for the earlier account.
- **Acceptance:** delayed save around sign-out/account switching, rapid edits, trip changes, failed-save recovery and same-account reload. Preserve app-local sign-out and shared-identity isolation.
- **Supersession:** extends GL-009 to the new draft lifecycle; does not change shared Auth settings or identity ownership.

## GL-022 — Detected sensitive draft content stays unsent and unsaved

- **Status:** accepted implementation choice. **Implementation:** implemented in working source; privacy regressions included, final integrated verification in progress.
- **Source:** GL-007; [draft detector](../src/lib/draft-privacy.ts), [planning request checks](../src/lib/ai/planning.ts), [planning API](../src/app/api/plan/route.ts), [intake](../src/components/Documents.tsx).
- **Decision and rationale:** apply the existing detector to normalized planning input, refinement context, generated/current outline fields and unconfirmed notes at the relevant cache/save/send boundaries. Check the supplied previous outline as well as the latest prompt before calling the planning provider. If flagged, remove the browser recovery copy and block the app's draft save or AI request with an actionable explanation.
- **User consequence:** flagged unfinished text remains only in the current page so the traveler can remove it; it is intentionally not recoverable after reload. Detection is partial, particularly for scans or unfamiliar identifier formats. A detector pass is not permission to include private records; travelers must redact deliberately.
- **Acceptance:** synthetic sensitive input in prompts, follow-up answers, previous outlines and notes must not be cached, saved by the app or sent to the provider. Verify safe text remains usable and detector limits stay visible.
- **Supersession:** strengthens GL-007 for newly retained drafts; does not claim universal detection or retention of original documents.

## GL-023 — Keep task controls, feedback and storage context understandable

- **Status:** accepted implementation choice. **Implementation:** implemented in working source; focused tests passed, full integrated acceptance in progress.
- **Source:** UX-07/10/11/12/13; [section guidance](../src/lib/guidance.ts), [Schedule](../src/components/Schedule.tsx), [Modal](../src/components/shared.tsx), [save feedback](../src/components/Gateleaf.tsx), [mobile cases](../tests/e2e/mobile-workspace.spec.ts).
- **Decision and rationale:** selected Schedule gets its own next action rather than an unrelated passport question. Keep live filing requests visible as explicit trip-wide reminders. Compact repeated mobile framing, provide a day chooser and first-incomplete-day action, and retain detailed review/conflict requirements at export. Keep long-dialog Close/header and primary actions visible while content scrolls; preserve native dialog semantics, keyboard containment and opener focus.
- **User consequence:** the editing task is reachable sooner. PDF status shows covered dates and day count; revision identifiers remain useful in filenames. Save messages distinguish fictional-example updates, guest-tab updates and a saved private trip. None of these changes relaxes review or filing safeguards.
- **Acceptance:** reproduce the original mobile/empty-Schedule cases, error-state dialog scrolling, keyboard navigation and restored focus; verify incomplete/conflicting schedules remain drafts and test each save context. Focused component checks measured the first example date at y=693 with bottom=740 at 375×812; this is component evidence, not the final hosted measurement.
- **Supersession:** refines GL-004/006 feedback and navigation; preserves evidence review and the global returning-trip routing.

## GL-024 — Record interim evidence without declaring the release complete

- **Status:** accepted reporting decision. **Implementation:** acceptance is in progress, not closed.
- **Source:** GL-014, user's fresh-user audit request, coordinator's 19 December integration updates, [acceptance report](ux-fixes-2026-12-19.md) and the linked test files above.
- **Decision and rationale:** separate source implementation, focused regression results, live model behavior, final integrated acceptance and production publication. Do not transfer a pass from an earlier build to later edits without rechecking the affected behavior.
- **Evidence available at this amendment:** the coordinator reported a successful production build, 259 unit passes and one skip, six integrated intake passes and two mobile passes. Its guest UI run at local port 3033 submitted the exact “Help me plan a journey to Japan” request, received POST 200 and displayed a seven-day plan with two questions through the configured provider. A further guest refinement produced a Tokyo-only plan while dates remained unknown. Separately, the mobile work passed 30 guidance/review/export unit cases and headless component checks at 375×812 and 320×568. These are interim reports/checks on integration source, not a single immutable final-release acceptance run; the coordinator's acceptance report must supply exact served/source identity and remaining results.
- **User consequence:** a useful live first-prompt result is now recorded, while full final verification, the public localhost handoff and hosted rollout must still be verified independently. No human participant study or production release is claimed here.
- **Acceptance remaining:** complete the contract's full user-goal gate, repeat the original failures on the final served build, record residual gaps, then verify the eventual hosted release under GL-012. Keep browser work in the background under GL-013.
- **Supersession:** updates GL-014's original “no first-prompt pass recorded” status; preserves its distinction between fixtures, agent walkthroughs and human usability evidence.

## GL-025 — Close the 13 findings on a verified local runtime

- **Date/source:** 19 December 2026; user's request to fix all 13 issues, repeat the original goal, commit/push and preserve decisions. See [the final acceptance report](ux-fixes-2026-12-19.md).
- **Status:** accepted. **Implementation:** all 13 fixes implemented and accepted locally; hosted rollout is still scheduled under GL-012.
- **Decision and rationale:** close findings only after the changed compiled app completes the original task and applicable regressions. Keep the old audit/interim decision records as history. Record the served runtime separately from later test/documentation commits and production.
- **Evidence:** runtime `0b05ecf`, build `YJNSqyoTaKtMZlg8SmfSl`, now served by the existing local supervisor on 3026 with the user's data/config preserved. Real original prompt and Tokyo-only refinement returned 200; all seven days, download and reload worked without sign-in/uploads/dates. Final 375×812 entry/action and Schedule date are visible without the earlier scroll barrier. 261 unit passes / 1 hosted skip, 56 evaluation cases, 300 extended cases, 67 unique browser cases and 100 extended journeys passed. The report explains the two selector corrections and preserves their failed-run provenance.
- **User consequence:** the user can try the actual new planner on their existing localhost. Documents remains separate; original records still show why evidence-only and fixture-led testing missed the first-use goal. No human usability study, new Google consent or hosted planner acceptance is implied.
- **Release boundary:** keep the existing 20 December 18:15/20:15 IST continuation/check. Re-read latest tested main and deployment state; verify real guest planning and saved/account isolation on the eventual exact READY build. Do not infer deployment from a push or repeat an already completed rollout.
- **Supersession:** closes local acceptance statements in GL-017–GL-024 and the original 13-issue audit. Does not supersede the privacy, no-invention, browser-background or free-plan constraints, and does not mark production released.
