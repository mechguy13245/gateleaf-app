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

**Latest amendment, 19 December 2026:** after trying the locally accepted outline-first flow, the user rejected its static loader and generic first-week output because missing dates and companions had not been requested. Read GL-026–GL-030 first. GL-026–GL-029 supersede GL-017's outline-before-context decision for new first-use planning and narrow what GL-024/GL-025 established: successful generation/recovery is not evidence of sufficient personalization. GL-030 closes local browser/live-provider acceptance of the replacement and the localhost 3026 refresh in the [context-first report](context-first-planning-2026-12-19.md); production remains unchanged. The original entries below, including their interim status statements, are retained as historical records. GL-012/GL-013 still govern the free-plan release window and background-only browser work.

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

## 19 December 2026 context-first amendments

The following adopted changes respond to the user's later report that a general Japan request spent time on an unhelpful “Building your plan” wait and returned a first-week itinerary without first asking when or with whom they wanted to travel. They change the earlier response order; they do not erase the prior tests or claim that the replacement has already passed integrated acceptance. The coordinator owns the planned [context-first acceptance report](context-first-planning-2026-12-19.md).

## GL-026 — Gather missing trip context before generating an itinerary

- **Date/source:** 19 December 2026; user's latest loader/context complaint and instruction to ask for dates and travel companions when omitted. Implementation references: [planner](../src/components/Planner.tsx), [questions](../src/components/PlanningQuestions.tsx), [context schema](../src/lib/planning.ts), [brief extraction and planning](../src/lib/ai/planning.ts).
- **Status:** accepted. **Implementation:** source implementation/integration underway; central browser and live-provider acceptance pending.
- **Decision and rationale:** the initial prompt goes through a brief-extraction phase, not immediate itinerary generation. Extract only supplied timing, duration, companions, departure, interests, budget and pace; leave missing values empty. Do not infer a first week, solo travel, calendar dates or a starting location. Ask missing timing, duration and companions one compact question at a time. Known details skip redundant questions and remain editable. Flexible dates and explicitly unsure answers are valid choices. Show a reviewable brief with optional departure city, interests, budget and pace before the explicit **Build my Japan plan** action.
- **User consequence:** a traveler can begin with only “Help me plan a journey to Japan” and participate in shaping the route before waiting for an itinerary. No bookings, uploads, account, exact dates or private identities are required for this planning conversation. A supplied city is manually entered context, not detected location. Changing companion category clears an incompatible earlier group description. “Already in your brief” covers known or recovered answers without falsely attributing all of them to the original prompt.
- **Acceptance required:** vague request, fully specified request, partially specified request, flexible/unsure choices, editable supplied answers, companion-category correction and explicit final review. Verify that no itinerary request occurs while required context is still unanswered or before final submission, and that the resulting outline respects the confirmed brief. Exercise the configured provider and actual UI; no pass is recorded in this amendment.
- **Supersession:** supersedes GL-017's decision to generate a provisional outline before optional follow-up and its automatic seven-day starting assumption for a new underspecified request. Preserves guest access, planning/evidence separation, explicit provider choice and GL-018's deliberate schedule conversion. Earlier saved outlines/refinement compatibility is not permission to bypass the new first-use flow.

## GL-027 — Make the waiting state helpful without inventing progress

- **Date/source:** 19 December 2026; user's request for a more engaging loader with changing status. Implementation reference: [PlanningProgress](../src/components/PlanningProgress.tsx).
- **Status:** accepted. **Implementation:** source implementation/integration underway; central browser and live-provider acceptance pending.
- **Decision and rationale:** distinguish brief understanding, itinerary generation and refinement using the actual request phase. Use calm animated travel artwork, rotating explanatory copy, only the supplied trip details, elapsed waiting time, slow-response guidance and a working Stop control. Timed copy explains what matters to planning; it is not measured backend progress. Do not fabricate geolocation, search activity, live travel checks, percentages, completed milestones or a successful result while the request remains pending. Honor reduced motion and use restrained accessible status announcements.
- **User consequence:** the traveler can see why they are waiting, whether questions or a draft come next, and how to stop or recover. A longer wait must not imply that hidden bookings, browsing or location access are occurring. Refinement keeps the current draft available until a valid replacement arrives.
- **Acceptance required:** observe actual brief/plan/refine waits, changing guidance, elapsed time, reduced motion, keyboard access, slow/failing service, cancellation and retry. Verify that cancellation or a stale response cannot publish an unwanted result, and that the loader's claims match available capabilities. These central checks remain pending.
- **Supersession:** replaces the static planning wait accepted under the earlier implementation's narrower tests. Preserves GL-015's explicit provider boundary and the existing absence of geolocation, browsing and reservation tools; it does not introduce those capabilities.

## GL-028 — Preserve the traveler's brief, full duration and privacy boundaries

- **Date/source:** 19 December 2026; context-first implementation choices within the user's latest request and coordinator review. References: [question controls](../src/components/PlanningQuestions.tsx), [date helper](../src/lib/planning-dates.ts), [draft recovery](../src/lib/draft-recovery.ts), [draft privacy](../src/lib/draft-privacy.ts), [planning instructions](../src/lib/ai/planning.ts).
- **Status:** accepted. **Implementation:** source implementation/integration underway; central recovery, privacy and output acceptance pending.
- **Decision and rationale:** carry the seven bounded context fields and their association with the originating prompt through existing eligible draft recovery and account-save paths. Keep typing and useful answers during a failed request; changed original requests must not silently inherit a stale brief. Reuse the same account/trip binding, 24-hour same-tab recovery window, sensitive-draft checks and raw-file exclusions. A valid supplied ISO date range can derive inclusive duration only when duration is missing; preserve an explicit stated length. Accept custom whole-number trip lengths from 1–365 days while retaining the generated outline's 21-day limit. Keep a longer duration in the brief and disclose that the outline covers at most the first 21 days; do not silently shrink the trip itself. Make date-span differences visible at review.
- **User consequence:** a 30-day trip remains a 30-day trip even when the current draft covers only its first 21 days. Unknown timing stays unknown. An explicitly unsure duration permits a clearly labeled suggested length; an unanswered duration does not authorize an automatic first-week plan. The traveler can correct context without supplying names, IDs, bookings or access to their location. Eligible answers can recover under the existing storage limits; detected sensitive content remains unsent/unsaved, and detector limitations still apply.
- **Acceptance required:** supplied-date duration derivation, explicit-duration preservation, partial/reversed dates, custom-duration bounds, longer trips, reload during questions, changed-request invalidation, failed generation recovery and guest/account isolation. Include synthetic sensitive values in the new context fields and confirm the relevant send/save/recovery boundaries. Verify the generated outline's 21-day disclosure without relabeling the full trip. No integrated pass is recorded here.
- **Supersession:** extends GL-020–GL-022 to the structured brief and clarifies GL-017's 21-day outline bound. Preserves normal retention, account ownership, raw-document privacy, provisional-evidence separation and the absence of booking confirmations.

## GL-029 — Test whether the planner learned enough, not only whether it generated

- **Date/source:** 19 December 2026; user's renewed first-use complaint after the prior 13-issue acceptance. Historical references: GL-024, GL-025 and [the prior acceptance report](ux-fixes-2026-12-19.md). New evidence belongs in the coordinator-owned [context-first report](context-first-planning-2026-12-19.md).
- **Status:** accepted acceptance/reporting requirement. **Implementation:** revised gate documented; central browser and live-provider acceptance pending.
- **Decision and rationale:** the earlier runs demonstrated that the no-bookings prompt produced an outline and that refinement, download and reload worked on their recorded build. They also followed the adopted design that supplied a disclosed seven-day assumption before optional questions. Those tests did not establish that enough context was collected before generation, that the result matched a still-unstated traveler need, or that the wait felt informative. Closing the 13 findings was narrower than establishing that this first-use experience was sufficiently personalized. The later user observation exposes that missing acceptance criterion; retain the original results and record the new gap instead of treating test counts as a rebuttal.
- **User consequence:** the replacement is not reported as fixed merely because code, fixtures or a model response pass. Start from the user's vague Japan goal, observe meaningful questions, review actual choices, generate deliberately, inspect fidelity to the brief and check recovery across the complete experience. Include a specific prompt that should skip questions, an undecided traveler, a longer trip, mobile/keyboard/reduced-motion use, cancellation/failure and privacy/account boundaries.
- **Evidence/status:** this amendment records design and source work only. The coordinator must record the exact served/source revisions, synthetic inputs, observed results, live-provider boundaries and residual findings in the new report. It does not declare a replacement local pass, human usability study, localhost update or production release.
- **Supersession:** extends GL-014's user-goal gate and qualifies the scope of GL-024/GL-025 without deleting their evidence. Keep GL-012's coordinated free-plan release and GL-013's background-only browser constraints unchanged; local acceptance, push and production READY remain separate states.

## GL-030 — Close context-first acceptance on the verified local runtime

- **Date/source:** 19 December 2026; the user's requirement to ask missing timing/duration/companions before a Japan plan, provide useful truthful animated waiting feedback, and preserve decisions in documentation. See the coordinator's [context-first acceptance report](context-first-planning-2026-12-19.md).
- **Status:** accepted. **Implementation:** GL-026–GL-029 implemented and accepted locally; the immutable runtime is now served on localhost 3026. Production publication and hosted acceptance remain outstanding under GL-012.
- **Decision and rationale:** close the context-first complaint after repeating the vague Japan goal through actual questions, reviewed choices and deliberate generation with the configured provider; also verify that a detailed prompt reaches review without redundant questions. Keep the exact served runtime, test provenance and output limits visible. Preserve all earlier records, including the narrower acceptance and the later complaint that exposed its missing criterion.
- **Live evidence:** runtime `9e5a5b1ac3aa9a0ac4ebdd6593580a401f06964b`, production-mode build `qicMDye_5VlMq1MCL_Zeh`. On an isolated guest workspace at localhost 3033, the real Bedrock response to `Help me plan a journey to Japan.` left all seven brief fields empty (HTTP 200, about 3.8 seconds) and led to questions before any outline. Flexible timing, 10 days, two adults and one child, Delhi, food/parks/quiet neighborhoods and relaxed pace produced ten numbered provisional days after explicit review/submission (HTTP 200, about 8.3 seconds). A supplied 1–10 April 2027 range with partner/Delhi/gardens/food/relaxed pace went directly to editable review with inclusive ten-day duration; at 375px, optional prefilled choices were collapsed and the page had no horizontal overflow.
- **Regression evidence:** full lint, TypeScript and production build passed; 280 unit cases passed with one existing hosted-only skip, plus 48 focused planning/context/draft passes. Evidence evaluations passed 56 cases; extended evaluations passed 300 cases / 2,166 checks; all 100 extended browser journeys passed. The full regular browser run had 77 passes and two test-assertion failures. After test-only corrections, all 18 planning cases passed: this establishes 79 unique browser cases passing across full/focused runs, not one clean 79-case full run. Failed/interim logs and the reasons for the corrections are retained in the report's local evidence directory.
- **Local handoff:** the existing supervisor switched to the immutable runtime on 19 December at 14:49:30 UTC. Health checks passed through localhost and 127.0.0.1, existing configuration was retained and logical snapshots of the user's SQLite data matched exactly before/after. A fresh background guest tab on localhost 3026 repeated the exact vague prompt, received POST 200 and showed **When are you thinking of going?** with flexible/month/exact-date choices and no itinerary or upload requirement; no console errors were recorded. The complete family/detailed live walkthroughs used the identical runtime on 3033. Final closure-commit identity and its exact-head CI are separate from this served-runtime claim.
- **User consequence and limits:** the user can try the context-first flow on their existing localhost without losing local data. The wait uses animation, actual phase, rotating guidance, elapsed time and Stop without pretending to detect location or check live travel data. Plans remain provisional: transport times, route possibilities, prices, opening times and suitability were not independently verified. There was no new real Google sign-in roundtrip or human participant study. The full trip duration remains in the brief while each outline still covers at most 21 days.
- **Release boundary:** production is unchanged. Continue only the existing 20 December 18:15 IST release and 20:15 IST recovery/check schedules; select the latest tested main, verify the exact READY build and repeat hosted vague/detailed planning and saved/account isolation. Preserve the free-plan, background-browser, privacy and explicit-provider constraints.
- **Supersession:** closes the local integration/acceptance-pending statements in GL-026–GL-029 without rewriting those historical amendments. Extends GL-025's served-runtime reporting practice to this replacement; does not transfer the earlier flow's acceptance to the new one, claim final-commit CI, or mark production released.

## 19 December 2026 ICP user-test amendments

Source: the user's instruction to fix every finding in the ICP user test run on the localhost 3026/3003 release, recorded in [the ICP user-test audit](audits/2026-12-19-icp-user-test.md). The test was run as a first-time North Indian couple planning an April trip and filing at VFS New Delhi, on desktop and iPhone, with synthetic data. Entries GL-031 onward are implementation decisions taken under that instruction. Each entry names what it supersedes. Acceptance is closed only by repeating the original scenario on the served revision, per the [UX acceptance gate](product-contract.md#ux-acceptance-gate).

Reserved entry numbers for the parallel work streams: GL-031–GL-033 document upload and pasted bookings; GL-034–GL-037 planner engine and loader; GL-038–GL-040 planner screens; GL-041–GL-044 shared trips, retention and sign-in; GL-045–GL-047 app shell, wording and filing-office routing; GL-048–GL-050 visa itinerary and checklist exports; GL-051–GL-053 plan PDF and sharing; GL-054–GL-056 pricing and landing page; GL-057 onward coordinator acceptance.

## GL-034 — Normalize recoverable planner output and retry once

- **Date/source:** 20 December 2026; ICP finding 3 (2 of 6 builds failed: an "Update my plan" 502 after about 15 seconds, and an iPhone build ending "…add your preferred trip length" although 10 days had been chosen) and the coordinator's planner-engine brief. References: [planning boundary](../src/lib/ai/planning.ts), [normalizer](../src/lib/plan-normalize.ts), [plan route](../src/app/api/plan/route.ts).
- **Status:** accepted. **Implementation:** implemented on branch `fix/planner-engine`; not merged, served on localhost 3026 or deployed.
- **Diagnosis:** real Bedrock calls against the unchanged code (8cafcf9, default Haiku 4.5) rejected 4 of 20 replies (20%), all recoverable: `transport` over 400 characters (twice, once on the refinement, matching the 502), an empty `base` on the departure day and a seventh assumption. A Haiku 5.5 sample also returned the plan as a JSON string. Each became the same 502, whose copy asked for a trip length the traveler had already chosen. Stop reasons were `tool_use` and replies stayed under 2,200 output tokens, so the token limit was not the cause.
- **Decision and rationale:** normalize model output into the stored schema instead of rejecting it: clip at sentence or word boundaries, drop extra items and unknown fields, renumber days, parse a stringified plan, strip links and markup, order reversed estimates, omit the base on a final departure day and infer a missing base only from an unambiguous place. Reject only output with no usable days, an unknown outcome or a contradictory out-of-scope reply. Retry once automatically after unusable output, throttling or a provider error, within an 80-second budget (the route allows 90 seconds); access problems, cancellation, timeouts and out-of-scope answers are final. Brief extraction still keeps only real excerpts of the request, but drops a non-excerpt value instead of failing the brief, so that question is asked. Follow-up questions about supplied details and offers to book or check availability are dropped. The final failure copy no longer asks for anything already given: "The planner hit a snag and couldn’t finish a usable plan. Your request and choices are still here; try again." The streamed wait shows "The planner hit a snag. Trying again…" only while the real retry runs.
- **User consequence:** a slightly long or over-full reply no longer costs the traveler a build, and a failure keeps their text and choices with Try planning again. Retries are bounded to one per request; quotas count the request once.
- **Acceptance evidence:** the live pipeline script ([planning-live](../scripts/planning-live.ts)) succeeded in 64 of 64 runs across Haiku 4.5, Haiku 5.5, Sonnet 4.6 and Sonnet 5 on the five ICP scenarios; one automatic retry recovered a Sonnet 5 build (51 seconds). Background browser walkthroughs on an isolated 127.0.0.1:3044 instance with a temporary data directory and the configured Bedrock provider succeeded in 16 of 16 builds and refinements (served builds of 0c55189 and the final engine commit a69927e). Unit cases cover each recorded failure, the one-retry bound and the final copy. Hosted acceptance is outstanding.
- **Supersession:** replaces the planning boundary's reject-on-any-schema-violation behavior (GL-017 implementation) and the brief's all-or-nothing excerpt rule from GL-026's implementation; GL-026's guarantee that a value the traveler didn't supply is never kept is unchanged, as are GL-027's cancellation and stale-response guarantees.

## GL-035 — Check each plan against a Japan gazetteer, repair once, flag what remains

- **Date/source:** 20 December 2026; ICP finding 4 ("Kanazawa to Hiroshima via Naoshima", "Naoshima to Kyoto (via Hiroshima)", a summary Hiroshima day trip absent from the days, a ryokan described as booked and then offered, Koffee Mameya in Shimokitazawa, Café Bibliotic Hello! on the Philosopher's Path, Kofuku-ji in Osaka, and a generic parents' plan with Fushimi Inari for low walking, a repeated Arashiyama and no vegetarian guidance) and the coordinator's later "Kurama/Kibibe" report. References: [instructions](../src/lib/ai/planning.ts), [gazetteer](../src/lib/japan-places.ts), [check](../src/lib/plan-check.ts).
- **Status:** accepted. **Implementation:** implemented on `fix/planner-engine`; not merged or deployed.
- **Decision and rationale:** the instructions require an overnight `base` on every day except a final departure; sights only in the base, on a travel day's direct route or on a realistic day trip; ferry routes for islands; no repeats; a summary written from the days; no booking claims; and respect for pace, mobility and diet (dashi and bonito hide in broths, shojin ryori, Jain avoidance of onion, garlic and root vegetables). They ask for a per-day `estimateInr`, rail `transport` advice (including that a 7-day JR Pass rarely pays off for Tokyo–Kyoto–Osaka since its 2023 price rise, and that Kanazawa to Kyoto changes at Tsuruga since March 2024) and up to four India-relevant tips, with no live fares or timetables. A deterministic check uses a curated gazetteer of commonly suggested places with approximate coordinates, realistic day trips and usual rail transfers. It finds places outside a day's base or route, venue/neighbourhood mismatches, ferry islands "on the way", routes that double back, summaries mentioning places the days don't contain, lengths that differ from the brief, booking claims, repeated sights, stair-heavy sights without an easy-part caveat for limited walking, meat or fish suggested to vegetarians and near-miss spellings of a place in that day's area. Issues trigger one targeted repair request that lists them and returns only the corrected parts; a repair is kept only if it resolves more than it introduces. Without a model, the check drops redundant or booking questions and adds the vetted dashi/shojin and eVISA/eSIM tips when relevant ones are missing. Anything still unresolved is removed (an unsupported summary sentence) or flagged where the traveler reads it ("Check: …" on the day). The check stays silent where a base is outside the gazetteer and never adds places.
- **User consequence:** plans name the right town for each sight and avoid the impossible routes the check knows about; a known contradiction is fixed or visibly marked, never presented as verified. The check does not verify opening times, prices, availability, timetables or accessibility, and covers only its curated places.
- **Acceptance evidence:** every ICP error above is reproduced in unit cases and found. Live false alarms became regression cases: comparisons ("quieter than major Kyoto shrines"), airport cities on a departure day, Kamakura's and Nara's Great Buddhas, Nagoya as the Takayama transfer, Hikone, Nakagyo and Yayoi Kusama. Over 60 repaired live plans the final check finds 5 remaining issues, all genuine (three backtracks, two model typos) and none from the default planning model. In the browser walkthroughs 9 of 16 builds ran a repair, the loader named what it was fixing, and the delivered refinement texts carried no unresolved flag. Hosted acceptance and a human review of plan quality remain outstanding.
- **Supersession:** applies GL-003's suggestion/evidence separation to generated wording and extends GL-018's provisional-plan rule; fills the optional `base`, `estimateInr`, `transport` and `tips` fields from the shared plan contract.

## GL-036 — Plan with Sonnet 4.6 on Bedrock through an explicit planning-model setting

- **Date/source:** 20 December 2026; coordinator brief to compare Haiku 4.5 with a stronger Bedrock model and add a planning setting if it is clearly better at acceptable latency. References: [planning model](../src/lib/ai/planning.ts), [operations](operations.md#trip-planner-model-and-streaming).
- **Status:** accepted. **Implementation:** implemented on `fix/planner-engine`; production configuration unchanged.
- **Evidence:** the same five synthetic ICP prompts (couple with Kanazawa and Naoshima, exact April dates, parents, vague, refinement), two runs per model through the new pipeline, rechecked with the final check:

  | Model | Success | Median | p90 | First day (median) | Plans sent to repair | Left flagged |
  | --- | --- | --- | --- | --- | --- | --- |
  | Haiku 4.5 | 10/10 | 16.7 s | 23.5 s | 4.4 s | 5/10 | 2 |
  | Haiku 5.5 | 10/10 | 10.9 s | 14.2 s | 2.2 s | 5/10 | 0 |
  | Sonnet 4.6 | 10/10 | 27.0 s | 31.6 s | 7.0 s | 4/10 | 0 |
  | Sonnet 5 | 10/10 | 25.6 s | 28.6 s | 4.2 s | 2/10 | 1 |

  Read side by side, Sonnet 4.6 was clearly the most accurate: correct JR Pass advice in both samples, correct Hikari/Nozomi coverage, and specific vegetarian and limited-walking choices with two bases for the parents. Sonnet 5 twice said a 7-day JR Pass "likely pays off" for Tokyo–Kyoto–Osaka; Haiku 4.5 gave a 75-minute Kyoto–Osaka transfer, "Tosho-ji" for Toshogu and a Kyoto–Tokyo–Hakone backtrack; Haiku 5.5 was fast and mostly accurate but less polished.
- **Decision and rationale:** itinerary generation and repair use `BEDROCK_PLANNING_MODEL_ID`, defaulting to `us.anthropic.claude-sonnet-4-6`; the brief step and document reader keep `BEDROCK_MODEL_ID` (default Haiku 4.5). Streaming shows the first day after about 7 seconds, which keeps the longer total acceptable: the 16 browser builds took 21.9–48.6 seconds (median 27.4 seconds), with the first day after 4.4–8.1 seconds. The Anthropic adapter uses `ANTHROPIC_PLANNING_MODEL_ID` when set and otherwise its configured `ANTHROPIC_MODEL_ID`, because the production key's access to another model could not be checked (direct-key calls were outside this work). There is no fallback to another model or provider: an unavailable planning model shows the existing "temporarily unavailable" recovery (GL-015).
- **Production implications:** production runs `AI_PROVIDER=anthropic` with Haiku 4.5 and is unchanged. To adopt the stronger planner there, set `ANTHROPIC_PLANNING_MODEL_ID` (for example `claude-sonnet-4-6`) after confirming that key can call it, then repeat a hosted build. Bedrock credentials, local or hosted, must be allowed to invoke the Sonnet 4.6 inference profile. Vercel documents a 300-second default and maximum function duration on the Hobby plan with Fluid compute, which is on by default (documentation updated 16 December 2026; this project's setting was not inspected because Vercel commands were outside this work). `/api/plan` keeps `maxDuration = 90` with an 80-second planning budget, and active-CPU billing pauses while the function waits for the provider. A Sonnet plan costs roughly three times a Haiku plan.
- **Supersession:** supersedes the implicit rule that planning uses the document reader's model; GL-015's explicit-provider rule and GL-012's free-plan constraint are unchanged.

## GL-037 — Read exact dates in the traveler's words and stream a painted, honest wait

- **Date/source:** 20 December 2026; ICP finding 10 ("3 to 13 april 2027" still led to "How much time do you have in Japan?"), the brief-tidy request ("3–13 Apr 2027 · You + partner") and the loader review (flat clip-art, rotating tips read as progress, a plan that "just pops in", and the 530 KB journey image downloading on the first screen). References: [dates](../src/lib/planning-dates.ts), [brief chips](../src/lib/brief-format.ts), [loader](../src/components/PlanningProgress.tsx), [stream client](../src/components/usePlanStream.ts), [plan route](../src/app/api/plan/route.ts).
- **Status:** accepted. **Implementation:** implemented on `fix/planner-engine`; not merged or served on 3026.
- **Decision and rationale:** an exact range in natural wording ("3 to 13 april 2027", "April 3–13, 2027", "3rd-13th April", "28 March to 5 April 2027", "3/4/2027 – 13/4/2027") supplies the inclusive length as an ISO range does. Numeric dates read in Indian day/month order, a missing year means the next occurrence of the start date, and approximate, partial, alternative or month/day-only dates are not guessed. An explicit length still wins; the 1–365-day and 21-day rules are unchanged; the questions treat such a range as exact dates. `briefChips` tidies the brief for display only ("3–13 Apr 2027", "11 days", "You + partner", "You + parents (60s)", "₹2 lakh per person"). The plan route streams newline-delimited JSON to clients that ask for it: the stage actually running, each completed day as Bedrock writes it (fine-grained tool streaming; without it every day arrived together at the end), then the validated plan, which replaces the preview. The loader uses the landing page's painted train-window print with a slow pan and passing light, still under reduced motion. Its polite status changes only with real stages: writing; every day written while the summary, rail advice and tips are added; checking each day's places and routes; fixing the listed details; the one retry. Rotating lines are labelled tips outside the live region, and a visible "N of M days written" counter is not announced per day. Stop, elapsed time and slow-reply recovery are kept. Older clients and the Anthropic adapter keep the single JSON response with the same generic writing stage. The first screen's example card uses a 47 KB crop; the loader's 49–123 KB crops load only when planning starts.
- **User consequence:** a traveler who writes exact dates goes straight to review with the right length. While waiting they watch their days arrive about every 1.5 seconds, see what is really happening and read their brief in tidy form; nothing claims searches, bookings, percentages or completion that isn't real.
- **Acceptance evidence:** on 127.0.0.1:3044 (served builds of 0c55189 and a69927e; temporary data; Bedrock), the exact-dates prompt went straight to review with "11 days" and "Your dates span 11 days" at 1440×900 and in WebKit iPhone 15 emulation at 390×844, while the vague prompt asked all three questions. Days streamed into the loader in all 16 builds, with reduced-motion and no-overflow checks at both widths. In every run the first screen requested only `/art/journey-card-720.webp`, never `/journey.webp` (re-encoded 530 KB → 421 KB). The planning e2e suite (20 cases) and unit cases cover the dates, chips, stream protocol, stages and stale/stopped streams. Screenshots are outside the repository with the coordinator's evidence. Hosted acceptance is outstanding.
- **Supersession:** extends GL-028's ISO-only length rule to natural exact ranges, and replaces GL-027's rotating explanatory copy as the status with real stream stages (tips remain, labelled as tips). GL-027's no-fabricated-progress rule, Stop and reduced motion are kept.
