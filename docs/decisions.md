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
- **Later amendment:** GL-057 replaces the coordinated CLI release with Git auto-deployment from public repositories; the free plan itself stays.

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
- **Later amendment:** GL-054 replaces the planned USD tiers with free pilot access and a planned ₹799 per-trip price.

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

## GL-038 — Give the Plan home one task and show what a plan looks like

- **Date/source:** 20 December 2026 (IST), under the user's 19 December instruction to fix every ICP user-test finding; finding 1 (“the first screen asks too much”) and the look-and-feel finding. Implementation: [Plan home block](../src/components/Gateleaf.tsx), [planner](../src/components/Planner.tsx), [example card](../src/components/PlanSample.tsx).
- **Status:** accepted. **Implementation:** implemented; merged to `main` on 20 December 2026 together with the GL-051–GL-053 share controls in the result header. Hosted acceptance is recorded by the coordinator after the remaining work streams merge.
- **Decision and rationale:** the Plan home renders only the planner. It keeps one primary **Plan my trip** action and one quiet **I already have bookings** link that opens the Documents tab. The Documents intake (Enter manually, Build my checklist, the upload area, “What you’ll get” and the example card) no longer renders under the planner on the Plan home; the Documents component stays mounted for its own tab so selected files survive tab switches. Five competing actions and an empty right column made the first screen read as a form rather than the trip the landing page promises. On screens 961px and wider the right column shows the landing page’s painted Kawaguchi art with a clearly labelled example day: route, one day, a night base and a rupee range marked “estimate”, captioned “An example of what you’ll get … Nothing is booked, and Gateleaf doesn’t submit or approve visas”. That keeps the visa disclaimer the old Plan-home intake showed; the Documents tab always opens in its started view, so its version of the line no longer appears. The art is a CSS background inside that media query, so phones download no image; they see the example as text below the form.
- **User consequence:** a first-time visitor has one obvious next step and still needs no account, booking or upload (GL-017), and context questions still come first (GL-026). Existing evidence is one tap away through the link or the Documents tab, the checklist is in Travelers, and the fictional example is in **My trips → Explore example trip**, so neither is one tap from the first screen any more. The landing page’s **Start a trip** (`/#start`) now lands on this single task. The first screen no longer loads the 543 KB `journey.webp` that the example card used.
- **Acceptance evidence:** browser cases in [plan-screens.spec.ts](../tests/e2e/plan-screens.spec.ts) at 1440×900 and 390×844 check the single action, the absent intake controls, the bookings link, no horizontal overflow, `kawaguchi.webp` requested only at desktop width and `journey.webp` never requested. Headless screenshots at 1440×900 (Chromium) and iPhone 15 (WebKit, 393×659 visible) show the CTA within the first screen. The specs that previously opened manual entry, the checklist or the example from the Plan home now go through the link, the Travelers tab or My trips. A human study has not been run.
- **Supersession:** replaces the Plan-home composition used since GL-017/GL-019, which showed the Documents intake and a **Review documents** link beneath the planner. It does not change GL-019’s planning/evidence routing or recovery, GL-020–GL-022 storage and privacy, or GL-026’s question order.

## GL-039 — Lead the plan page with the trip: title and days first, details folded

- **Date/source:** 20 December 2026 (IST); ICP finding 2 (plan page), finding 4 (“Edit day” wraps) and the shared field contract that the planner-engine work stream fills (`base`, `estimateInr`, `transport`, `tips` in [the plan schema](../src/lib/planning.ts)). Implementation: [planner](../src/components/Planner.tsx), [display helpers](../src/lib/planning-draft.ts).
- **Status:** accepted. **Implementation:** implemented; merged to `main` on 20 December 2026. Until the planner-engine work stream (GL-034–GL-037) merges, live outlines omit `base` and `estimateInr`, so the route strip and rupee totals stay hidden while transport and tips show.
- **Decision and rationale:** when a generated or reworked plan lands, the page scrolls to its title after the loader has gone and focuses it. A 44px scroll margin keeps the eyebrow in view; the scroll is instant with reduced motion. The original request folds into a compact **Your request** bar with **Edit request**. The plan then shows its title, the always-visible note “Provisional ideas — no bookings are confirmed”, a route strip built from consecutive overnight `base` cities (for example “Tokyo · 4 nights → Kyoto · 3 → Osaka · 2”) and a rough per-person total, followed by the days. Each day shows its night base and “≈ ₹5k–7k per person · estimate” when supplied. The total names its coverage (“for 10 days” or “for 8 of 10 days”), says it covers food, local travel and entry fees, and says it excludes flights and hotels and is not a live price. Transport/JR Pass advice and up to four tips sit beside the days on desktop and after them on phones, labelled as advice whose fares, timetables and passes weren’t checked live. Summary, assumptions, the brief chips and the planner’s questions fold into a **Details** disclosure directly above the rework box. The sentence “Your document facts haven’t changed” appears only when the trip has evidence. Days fade and rise into place in order: about 1.2 s for ten days, skipped entirely with reduced motion. **Edit day** never wraps. Outlines without the optional fields show only their days.
- **User consequence:** the traveler sees the trip they asked for before the fine print. Rupee figures are always rough planning estimates, never bookings, quotes or checked prices, and visa decisions are never implied. The planner’s follow-up questions are one tap away rather than in the way of Day 1. A wrong or missing city in `base` shows exactly as the model gave it; the route strip doesn’t validate geography.
- **Acceptance evidence:** in WebKit iPhone 15 emulation (393×659 visible) with a full synthetic outline, the title sits 32px from the viewport top after landing and Day 1 occupies y=377–595, entirely in the first screen. Day 1 starts 855px down the document: 1.30 screens at 659 and 1.01 at 390×844, down from about 3.7 screens in the ICP test. With the live Bedrock outline (no route/estimate band) Day 1 sits at y=242–417 after landing and 720px down the document. Desktop 1440×900: Day 1 starts 757–777px down, which is on the first screen even before scrolling. Every **Edit day** control measured 34px tall. Frame sampling showed Day 1, 5 and 10 at full opacity by about 0.6, 0.8 and 1.3 s, and reduced motion produced no animations. On the isolated 3046 instance, live Bedrock built the synthetic ICP prompt “japan trip in april with my boyfriend, 10 days, street food, coffee and quiet heritage” (HTTP 200, about 10.3 s). It rendered transport and four tips; with no `base`/`estimateInr` in that output, the route strip and totals were correctly absent. Browser cases cover route, estimates, advice, Details, older outlines, focus, Day 1 in view and reduced motion. The live outline’s geography and suitability were not independently verified.
- **Supersession:** replaces GL-018’s presentation, which put the summary, open assumptions and the “Make it yours” questions before the route and kept the full request form above the plan. GL-018’s refinement, provisional download and deliberate schedule conversion rules are unchanged, as is GL-027’s loader, which the engine work stream owns. The share/download button group stays as the slot for the plan-sharing work stream.

## GL-040 — Reworks and the brief use the traveler’s words

- **Date/source:** 20 December 2026 (IST); ICP finding 3 (rework machine text, stale trip title, “Seven days…” placeholder) and finding 5 (brief review free-text boxes). Implementation: [refinement and display helpers](../src/lib/planning-draft.ts), [planner](../src/components/Planner.tsx), [brief review](../src/components/PlanningQuestions.tsx).
- **Status:** accepted. **Implementation:** implemented; merged to `main` on 20 December 2026.
- **Decision and rationale:**
  - A refinement is saved and shown as the traveler’s own words: the original request, then each change as its own paragraph. The “My preferences / answers:” label is gone, and older drafts that still contain it display without it. The previous outline still travels with each refinement. Reworking the brief still re-extracts only the changes made since the reviewed brief: a one-line change inside `plan()` matches the plain paragraphs.
  - A generated or reworked plan renames the trip when its title is still the default or the previous plan’s title. A name the traveler chose is kept. This is a second one-line change inside `plan()`.
  - The rework placeholder is built from the brief and outline, for example “More time in Kyoto, a slower Day 5 and more street food.”, and never states a trip length or date.
  - The brief review shows its optional details as chips instead of collapsed free-text boxes:
    - interests (food, temples & gardens, anime & games, shopping, nature & walks, art & design, onsen, nightlife), choose several, plus **Something else** in the traveler’s own words;
    - a rough per-person budget including flights (Under ₹1 lakh, ₹1–2 lakh, ₹2–3 lakh, ₹3 lakh+, Not sure yet), stored in the existing `budget` text;
    - pace (Relaxed, Balanced, Packed, Not sure yet).

    Departure stays a typed city. A supplied answer that matches no chip stays as a pressed chip in the traveler’s quoted words, and tapping a chosen chip clears it. A `briefChips` summary line sits under the heading. On phones the back and **Build my Japan plan** actions stay in one sticky row.
- **User consequence:** the request box never shows machine labels. The header title matches the newest plan unless the traveler renamed the trip. Optional details take a few taps and stay optional. Supplied core answers are still never asked again, and flexible or unsure answers remain valid (GL-026/GL-028). A budget chip is the traveler’s stated preference, not a quote. The planner now tells the latest change from the original request by the previous outline and paragraph order rather than an explicit label. The engine work stream may want its instructions to name the final paragraph as the latest change.
- **Acceptance evidence:** eight unit cases in [plan-display.test.ts](../tests/plan-display.test.ts) cover the request text, title rule, route grouping, rupee formatting, older outlines, the brief-derived placeholder and chip serialization. Browser cases in [plan-screens.spec.ts](../tests/e2e/plan-screens.spec.ts) and [planning.spec.ts](../tests/e2e/planning.spec.ts) cover the request text after a rework, the renamed trip, the re-extracted changes, the chip payloads, unlisted answers and the sticky action. On the isolated instance, a live Bedrock rework (HTTP 200, about 11.3 s) kept the traveler’s words in the request bar and textarea. The model kept the same plan title on that rework, so the title change itself was verified with mocked responses, not live.
- **Supersession:** replaces the machine-labelled `refinePrompt` format, the rule that renamed a trip only while it was titled “Japan”, the fixed “Seven days…” placeholder, and the review step’s free-text interests, free-text budget and pace select introduced with GL-026/GL-028. GL-026/GL-028’s question order, brief recovery, privacy checks and 21-day outline limit are unchanged.

## GL-048 — Make the Japan visa itinerary embassy-ready without inventing bookings

- **Date/source:** 19–20 December 2026; ICP user-test finding 8 (“The Schedule of Stay reads like a blog post”: pasted plan paragraphs with “or” choices) and the coordinator's brief for the visa-itinerary work stream. References: [concise rows](../src/lib/itinerary-text.ts), [stay fills and change model](../src/lib/itinerary.ts), [rewrite provider](../src/lib/ai/itinerary.ts), [route](../src/app/api/itinerary/route.ts), [preview](../src/components/EmbassyReady.tsx), [Schedule](../src/components/Schedule.tsx), [plan conversion](../src/lib/planning-draft.ts), [tests](../tests/itinerary.test.ts), [browser cases](../tests/e2e/embassy-ready.spec.ts).
- **Status:** accepted. **Implementation:** implemented, with the local live-provider walkthrough below; merged to `main` on 20 December 2026. Every push to `main` deploys production (GL-057). The coordinator records hosted acceptance after the remaining work streams merge.
- **Decision and rationale:** embassy itineraries are short and definite, and the traveler must stay in control of what is filed.
  - **Use these ideas in my schedule** now writes one line of about 120 characters per day from that day's own words, for example “Tokyo — Tsukiji Outer Market, Asakusa, Senso-ji Temple”. It keeps the first option of each alternative, drops hedged, advisory and parenthetical text and never treats a month or weekday as a place. A plain route keeps its transport, origin and stop (“Travel from Takayama to Kyoto by train”, “… by Shinkansen via Nagoya”). The plan's optional overnight `base` is added when the line does not mention it (“Return to Kyoto.”); a vague base such as “Tokyo/Kyoto transit” is not printed. The full ideas stay in Plan.
  - **Make it embassy-ready**, in the Schedule tools row and at the top of Review & export, previews every proposed change; the traveler accepts or rejects each one. Activity rewrites come from the configured provider: Bedrock Converse with a forced response tool, honoring an explicit `AI_PROVIDER` with no fallback (GL-015). Only numbered activity text is sent: no dates, hotels, contacts, names or sources. Each returned line is offered only if it is plain, definite (no “or”, hedging, question or exclamation marks, links), at most 150 characters, names no place, number or time that the day's text lacks, and does not reverse a journey. A leftover “or” keeps its first option; punctuation-only edits are not offered; anything else is reported as kept as written.
  - Accommodation and contact are never written by AI. Blank or “Same as above” cells are filled only from the single confirmed stay covering that night; a value the traveler typed is never replaced, and overlapping stays are not resolved. Nights without a stay, overlapping stays and refused lines stay listed under **Still needs you**.
  - Applying is undoable and resets the review, so exports stay marked DRAFT until the traveler reviews every day (GL-003). The route checks origin, content type and size, validates the schema and runs the privacy detector before admission or any provider call; the browser blocks detected identifiers first (GL-022). Rewrites share the planner's durable admission limits (20 per network per hour, 3 concurrent), use a 60-second provider deadline and a 75-second route limit. If the rewrite is unavailable, the preview says so, still offers the stay fills and offers a basic clean-up that only shortens the row's own words.
- **User consequence:** a plan becomes concise daily rows, and a note-like schedule becomes embassy-style lines in one reviewed step. The traveler sees exactly what changes, where each hotel came from and what is still missing. AI suggestions are labelled “Rewritten by AI · check it”; grounding prevents invented places, times and bookings but cannot prove a line is sensible. Plan geography slips are copied faithfully (planner quality is GL-034–GL-037).
- **Live evidence:** final run on the clean committed revision `2a9f007`, production build served by this worktree at `http://127.0.0.1:3051` on 19 December 2026, 19:39:51–19:40:17 UTC (20 December 01:09–01:10 IST). Guest session, fresh temporary data directory, background headless Chromium at 1440×900 and 390×844, synthetic data, configured Bedrock provider. The request “Plan an 11-day trip to Japan, 3 to 13 April 2027, with my partner, starting from Delhi…” reached review in 2.4 s and an 11-day plan in 12.4 s. Using it from 3 April created concise rows such as “Tokyo — Yanaka, Ueno” and “Tokyo to Kyoto by Shinkansen — Gion”. Manual flights (2–13 April) and two stays left 6–10 April without a stay; the traveler typed “Same as above” on 4 April. Make it embassy-ready returned four checked activity lines from Bedrock in 2.3 s plus the 4 April hotel and contact from the confirmed stay. One line was declined and five changes applied; the review reset, **Still needs you** named 6–10 April and the draft PDF stayed DRAFT. Earlier runs on intermediate revisions exposed a reversed route (“Shinkansen from Takayama to Nagoya”), a month read as a place, a vague overnight base and mixed numbered options; each now has a regression test. In one earlier run the planner returned 502 once and succeeded on the app's retry. A direct API call with the user test's paragraph rows returned HTTP 200 in 2.3 s and refused a line that kept an “or”.
- **Regression evidence (at `2a9f007`):** lint with no problems; TypeScript; 309 unit tests with 308 passing and the existing hosted-only skip; evaluations 56/56 and 300/300 (2,166 checks), none unsafe; production build; full browser suite 82 passed, the earlier 79 plus three new embassy-ready cases; related specs 34 passed.
- **Limits:** the deterministic lines are heuristic and English-capitalization based; they can drop detail or list foods as sights. The AI check is lexical, not semantic. No city/hotel consistency check exists. Hosted acceptance, a human study and the merged revision's acceptance remain open.
- **Supersession:** amends GL-018. Converted rows are now concise, and contact/accommodation are copied when a confirmed stay already covers that night (blank otherwise); explicit action, unreviewed rows, manual draft dates and no overwrite are unchanged. Extends GL-022's detector to the new send boundary. The full explanation sits in Review & export, with a compact tools link, so Day 1 stays on the first 375×812 screen (GL-023).

## GL-049 — A compact, readable Japan visa itinerary export

- **Date/source:** 19–20 December 2026; ICP finding 8 (“11 days take 3 pages”) and the user test's wording table (“Japan visa itinerary (Schedule of Stay)”; “10 of 10 days planned · 4 of 11 nights have a hotel”). References: [layout](../src/lib/packet/layout.ts), [PDF and DOCX](../src/lib/export.ts), [file names](../src/lib/packet/filenames.ts), [tests](../tests/packet-export.test.ts), [file-name tests](../tests/schedule-review.test.ts).
- **Status:** accepted. **Implementation:** implemented; merged to `main` on 20 December 2026. Hosted acceptance follows as in GL-048.
- **Decision and rationale:**
  - **Title:** the document and the Schedule heading read “Japan visa itinerary (Schedule of Stay)”: the VFS name first, with MOFA's name kept recognisable.
  - **Columns and dates:** the four official columns stay Date, Activity Plan, Contact and Accommodation. Dates print as “3 Apr 2027” over the weekday, with the stay period under the title.
  - **Grid:** a 9-point A4 grid with two-line minimum rows fits 10–14 definite days on one page; the user test's 11 pasted paragraphs now take two pages instead of three.
  - **Repeated stays:** a contact or accommodation repeated from the row above prints once, then “Same as above” in a muted tone, and in full again at the top of each page. Merged cells were rejected: they read less clearly row by row and are awkward to edit in Word.
  - **Draft marking:** drafts carry a DRAFT tag at the top as well as in the footer until reviewed. Long emails break after “@”, “.” or “-”.
  - **Word export:** the DOCX mirrors all of this and sets its font, sizes and cell margins on every run and cell.
  - **File names:** `Gateleaf-Japan-visa-itinerary-3-to-13-Apr-2027[-draft]-<revision>.pdf|docx`. They are ASCII, keep the content revision that distinguishes edited copies (GL-023/UX-12) and never include traveler names.
  - **Day count:** the Schedule header shows real counts, for example “11 of 11 days planned · 5 of 10 nights have a hotel”. Nights exclude the departure day, and “Same as above” counts as a hotel.
- **User consequence:** the itinerary prints as one or two clean pages. A PDF printed before this layout used different page breaks; the changed-page comparison now uses the new layout, so reprint the full itinerary rather than swapping single pages into an older printout.
- **Evidence:** the final walkthrough's 11-day draft PDF is one page with DRAFT marks top and bottom; the fictional sample trip (12–15 January 2027) renders as a reviewed one-page itinerary without DRAFT. Unit tests cover one-page 10/11/14-day itineraries, the two-page bound for pasted paragraphs, “Same as above” page repetition, draft marks in PDF and DOCX, wrapping, date ranges and names. DOCX was inspected with macOS Quick Look, which ignores cell margins and page fields; the XML contains both. No Word or LibreOffice render was available.
- **Supersession:** replaces the `Gateleaf-Schedule-[Draft-]YYYY-MM-DD-YYYY-MM-DD-<revision>` names and the “N of M days filled” label. Preserves GL-023's revision-in-filename and readable PDF status, and GL-003's DRAFT marking.

## GL-050 — A private checklist PDF that matches the itinerary and names its traveler

- **Date/source:** 19–20 December 2026; the ICP user test's UI review (“The checklist PDF looks like a printout, with ‘[x]’ boxes and a ‘traveler-01’ file name”) and the coordinator's brief. References: [report model](../src/lib/packet/checklist.ts), [PDF](../src/lib/export.ts), [file name](../src/lib/packet/filenames.ts), [download](../src/components/People.tsx), [tests](../tests/applicant.test.ts).
- **Status:** accepted. **Implementation:** implemented; merged to `main` on 20 December 2026. Hosted acceptance follows as in GL-048.
- **Decision and rationale:**
  - **Style:** the checklist uses the itinerary's type, header and footer: “Japan visa checklist”, then “Traveler N · alias” and the documented route. Check boxes are drawn rather than typed.
  - **Print and bring:** the itinerary, passport copies, application form, travel dates and any covering letter.
  - **Carry on the day:** passport, previous passports, photograph, financial records, and student or relationship documents.
  - **Confirm first:** open passport-history and special-circumstance questions.
  - **Sources and checks:** every item shows its official source as a working link. Open checks and submitted or printed comparisons remain, and each file still covers one applicant (GL-005, GL-010).
  - **File name:** `Gateleaf-checklist-<alias>.pdf`, built from the alias with letters, marks and digits in any script, separators as hyphens and at most 40 characters. If two aliases sanitize alike, the traveler number is appended. With nothing printable left, it is `traveler-NN`.
- **User consequence:** organizers can tell downloaded checklists apart. The alias is the label the organizer typed, and the app already suggests aliases. It appears only in a file saved on that device and is not uploaded. The itinerary's own name still never includes travelers.
- **Evidence:** the final walkthrough downloaded `Gateleaf-checklist-Ishita.pdf` for a fictional alias. It ran to two pages with grouped sections, drawn boxes, source links and the open checks.
- **Limits:** the People tab still labels its checklist item “Schedule of Stay”; that list comes from shared rules outside this work stream.
- **Supersession:** replaces `Gateleaf-traveler-NN-checklist.pdf`, the “Paperwork review” layout and its “[x]” text markers. Checklist scope, sources and privacy rules are unchanged.

## GL-051 — Replace the text plan download with a designed provisional PDF

- **Date/source:** 20 December 2026, under the user's 19 December instruction to fix every ICP user-test finding: Finding 12, "Download plan gives a .txt file that includes the AI's assumptions and questions", in [the ICP user-test audit](audits/2026-12-19-icp-user-test.md). References: [shared outline](../src/lib/plan-share.ts), [plan PDF](../src/lib/plan-pdf.ts), [share controls](../src/components/PlanShare.tsx), [font derivation](../scripts/plan-fonts.py), [image derivation](../scripts/plan-share-assets.ts).
- **Status:** accepted implementation choice. **Implementation:** implemented; merged to `main` on 20 December 2026 (merge `ac1cec3`). Every push to `main` deploys production (GL-057); the localhost 3026 release is refreshed separately.
- **Decision and rationale:** **Download PDF** replaces the `.txt` download. The browser generates the PDF from an explicit allowlist: the title, numbered days with place and activity, and, where present, the overnight base and rough per-person INR estimate, transport advice and tips. The summary and assumptions restate the traveler's brief (companions, departure, budget), and the questions address the traveler, so all three are left out rather than reduced to a notes section. Every page carries a fixed "Provisional ideas — no bookings are confirmed" note and footer. ₹ figures are labelled rough per-person estimates that exclude international flights and hotels; a trip total appears only when every day has one. The route strip uses only overnight bases, so older outlines get no inferred route.
- **Design and fonts:** the PDF has a painted Lake Kawaguchi band and Newsreader and DM Sans type, matching the app and landing. Day blocks are kept together on a page and files are named `Japan-trip-plan-<short-title>.pdf`. pdf-lib cannot subset WOFF2 or variable fonts, so it embeds static OFL instances derived from the bundled fontsource packages, plus a 9 KB arrows subset of Zen Kaku Gothic New. Japanese text lazily uses the existing full Zen Kaku font. Characters with no glyph, such as emoji, are omitted with a visible notice instead of failing the download. Letter-spacing stays under PDF readers' word-gap threshold so labels copy and read as words.
- **User consequence:** the traveler gets a branded, phone-readable A4 plan, about 95 KB and three pages for ten days, to keep or forward. It cannot be mistaken for bookings or a Schedule of Stay. The first PDF fetches about 280 KB of fonts. The planner still shows the summary, assumptions and questions on screen. The download is the traveler's own copy, so it remains available when the privacy detector flags the plan; sharing does not (GL-052, GL-053). `planText` in `planning-draft.ts` is now unused and was left in place to avoid colliding with parallel planner edits.
- **Acceptance evidence:** [unit tests](../tests/plan-share.test.ts) extract the PDF text with pdfjs. They show the provisional note, route, nights, estimates, days, transport and tips present, and the summary, assumption, question and budget markers absent. They also cover an older outline without the optional fields, 21-day pagination, the Japanese fallback and the emoji notice. A [browser test](../tests/e2e/plan-share.spec.ts) checks a guest download's name and contents. Rendered pages were reviewed visually outside the repository. **Remaining:** repeat Finding 12's scenario on the coordinator's served revision; viewing in WhatsApp's document viewer on real phones was not tested.
- **Supersession:** supersedes the `.txt` download recorded in GL-018, whose requirement that the download is labelled provisional continues. It does not change GL-018's explicit schedule conversion or the Schedule of Stay exports (GL-048–GL-050).

## GL-052 — Read-only plan links: owner-only, outline-only, expiring and revocable

- **Date/source:** 20 December 2026, under the same instruction: Finding 12 ("a share link") and the audit's idea of "a shareable plan page with the painted art as the WhatsApp and Instagram preview image". References: [share storage](../src/lib/server/shares.ts), [share API](../src/app/api/share/route.ts), [public page](../src/app/p/[token]/page.tsx), [migration](../supabase/migrations/202612190051_gateleaf_plan_shares.sql).
- **Status:** accepted implementation choice. **Implementation:** implemented for SQLite and Postgres; merged to `main` on 20 December 2026 (merge `ac1cec3`). The coordinator applied `202612190051_gateleaf_plan_shares` to hosted Postgres before the release push. The hosted ledger then listed both migrations. `gateleaf.plan_shares` had row-level security enabled and forced, `SELECT, INSERT, UPDATE, DELETE` for `gateleaf_app` only, no `anon`, `authenticated` or `PUBLIC` grants, one server policy and no rows.
- **Guests may not create links.** A link puts a copy of the plan on Gateleaf's server and the public web. Requiring a signed-in owner means its creator can always stop it, abuse is bounded per account, deletion follows the account, and guest work still stays in the tab (GL-006, GL-020). Guests keep the PDF download and share-sheet sharing (GL-053). **Sign in to create a link** uses the existing sign-in, which carries tab work into the account (GL-021). The fictional example cannot publish links.
- **What a link holds:** one link per saved trip. It is a snapshot of the GL-051 allowlist, tidied of control and bidirectional-override characters, held to the planning schema's no-links text rules, and refused (HTTP 422) if the GL-022 detector flags any string. The token is 128 random bits (22 characters, `/p/<token>`) and is stored only as an HMAC digest. The snapshot, and the owner's copy of the token for copying it again, are AES-GCM encrypted with the app key and bound to the row.
- **Lifetime and stopping:** a link lasts 30 days from creation, capped at its trip's deletion date, so the date shown on creation is true; views do not renew it. **Update the shared plan** replaces the snapshot behind the same URL and restarts the period. The owner stops a link in **Plan → Share**, or on the shared page, where a same-site check recognises their session. A composite foreign key to the trip removes the link when the trip is deleted, expires and is purged, or its account is deleted, with no change to `trips.ts`. Backup and restore drop links, as they drop invitations.
- **Limits:** same-origin requests only, a 128 KB body, the existing account header binding, 30 creates or updates per 10 minutes per account and 120 checks or stops per minute. Expired links are purged on reads (at most every five minutes per instance) and on every create.
- **Public page:** server-rendered and readable without JavaScript. It carries `noindex, nofollow, nocache` and the `X-Robots-Tag`, plus Open Graph and Twitter tags with a static painted image. It shows the provisional note and a "Plan your own Japan trip" invitation, and lets recipients download the PDF. Unknown, stopped and expired links get the same friendly 404 with generic metadata.
- **User consequence:** a couple can send one link on WhatsApp that shows a painted preview and opens without an account. Family see a provisional plan that says nothing is booked, never the request, brief answers, documents, people or account. Anyone with the link can view or forward it until it stops; the dialog says so and shows the end date. Deleting the trip stops the link. A link is not shared editing; invited travelers still get separate copies (GL-010).
- **Acceptance evidence:** [storage and API tests](../tests/plan-share-store.test.ts) cover:
  - create, reuse, update and stop, with no access from another account;
  - neither the stored row nor the raw SQLite file contains the token, title, activities or the prompt, brief and summary markers;
  - 401, 403, 409, 413, 415, 422 and 429 guards;
  - expiry, the trip-date cap, purging, and trip and account cascades.

  The [restore drill](../tests/operations.test.ts) shows a restored copy has no links. [Browser tests](../tests/e2e/plan-share.spec.ts) open links in fresh contexts at 1440 and 390 px with no marker leakage, check preview tags for the `WhatsApp` and `facebookexternalhit` user agents, stop links from the dialog and the shared page, update after an edit, and check the 404 page. A PGlite run applied both migrations and executed every share statement as `gateleaf_app` under forced RLS: uniqueness, the foreign key and cascades held and `anon` was blocked. **Remaining:** apply the migration to hosted Postgres; check a hosted preview in real WhatsApp and Instagram clients (localhost is unreachable to their crawlers); run the coordinator's served-revision acceptance.
- **Supersession:** this is the separate decision GL-010 requires for any shared planning model. It covers read-only public outline snapshots only, and leaves GL-010's invitations and private copies unchanged. It preserves GL-007, GL-008, GL-011 (a link never extends a trip) and GL-022.

## GL-053 — Share from the phone's share sheet; WhatsApp link and copy otherwise

- **Date/source:** 20 December 2026, under the same instruction: Finding 12 ("a WhatsApp share") and the test persona, who shares by WhatsApp, mostly on mobile. Reference: [share controls](../src/components/PlanShare.tsx).
- **Status:** accepted implementation choice. **Implementation:** implemented; merged to `main` on 20 December 2026 (merge `ac1cec3`).
- **Controls:** a self-contained component with **Download PDF** and **Share** replaces only the old download button, inside the planner layout owned by GL-038–GL-040.
- **Phones:** when `navigator.canShare({ files })` is true, the dialog leads with **Share PDF…**. The PDF is prepared as the dialog opens, because a share sheet must open within the tap's user activation. It sends the file with three lines (title, day count and route, "Provisional ideas, nothing booked yet."), plus the link if one exists.
- **Everywhere else:** the dialog leads with the link. **Share on WhatsApp** is a real anchor to `https://wa.me/?text=` with the bold title, summary, provisional line and URL, opened in a new tab so popup timing cannot block it. **Copy link** falls back to manual selection, and **Share link…** appears when a share sheet exists.
- **Safeguards:** nothing is sent until the traveler chooses a target. A flagged plan disables the share-sheet and link actions with the GL-022 message. The social image is static so no plan text is rendered into images.
- **User consequence:** on a phone, WhatsApp appears in the share sheet with the PDF attached; on a desktop, WhatsApp opens with the message ready. Shared text never repeats the request or brief. Some apps drop the text when a file is attached.
- **Acceptance evidence:** [browser tests](../tests/e2e/plan-share.spec.ts) use a mocked Web Share API, recording the file name, type and size and the exact text. They also check the exact `wa.me` URL, the clipboard copy and focus after create and stop. Headless 1440×900 and 390×844 walkthroughs were reviewed. **Remaining:** real iOS Safari, Android Chrome and the WhatsApp and Instagram in-app browsers were not tested; Web Share was mocked.
- **Supersession:** replaces the single "Download plan" control in the planner's result header (GL-018). The rest of the planner layout is unchanged.

## GL-054 — Free pilot and a planned rupee price per trip

- **Date/source:** 19 December 2026; ICP user-test finding 2 ("Pricing shows $99, $499 and $999 a month, in US dollars") and the user's instruction to fix every finding. Implementation: [pricing UI](../src/components/Pricing.tsx), [price constant](../src/lib/pricing.ts), [browser checks](../tests/e2e/pricing.spec.ts).
- **Status:** accepted. **Implementation:** implemented in the app; checkout remains **not implemented**. The landing page carries the same figures under GL-055.
- **Decision and rationale:**
  - Replace the planned USD monthly subscriptions (Starter $99, Business $499, Enterprise $999) with "Free during the pilot" and one planned price: ₹799 per trip for up to four travellers. It is one payment per trip, not a subscription.
  - The ICP plans one holiday at a time, thinks in rupees, and compares Gateleaf with visa agents. Atlys charges ₹2,990 per person on top of about ₹1,300 per person in visa and VFS charges. Monthly business-software tiers in dollars read as the wrong product.
  - The amount follows the test report's recommendation, sitting below the agent alternative for a couple. It is a single constant that the user can change.
- **User consequence:**
  - Nobody is charged or asked to choose a plan.
  - The dialog shows the planned price and says it is not charged today. It adds that visa fees are paid separately at VFS, about ₹1,300 per person, and that checkout is unavailable.
- **Acceptance/evidence:**
  - `tests/e2e/pricing.spec.ts` checks:
    - the pilot heading;
    - the ₹799 planned-price card;
    - that no "$" or "/ month" appears;
    - no horizontal overflow at 1280, 390 and 320 px;
    - preserved guest input;
    - deep-link behaviour with the workspace available and unavailable.
  - Result: 5 passed on the coordinator checkout. Desktop and iPhone screenshots were reviewed.
- **Supersession:** supersedes GL-016's planned USD tiers. Keeps GL-016's rule that a planned price must not imply a working purchase. A real checkout, entitlements or a price change needs its own decision.

## GL-057 — Public repositories with Vercel Git auto-deployment

- **Date/source:** 19 December 2026, about 23:50 IST.
  - The user asked for the Gateleaf projects in the Helion Vercel account to deploy automatically from GitHub, like the other apps.
  - When told that the free plan links only public organization repositories, the user chose to make both repositories public and link them.
- **Status:** accepted. **Implementation:** implemented.
  - `mechguy13245/gateleaf-app` and `mechguy13245/gateleaf-landing` are public.
  - The `gateleaf-app` and `gateleaf-landing` Vercel projects (Hobby) are Git-linked with production branch `main`.
- **Decision and rationale:**
  - The earlier attempt to link the private repositories returned 409. SealByte, Veritas, Siftwake and VidLash deploy from public repositories in the same organization.
  - Before the change, the coordinator scanned both repositories' full history for credentials, keys, tokens, `.env` files and personal contact data. Only synthetic examples and GitHub no-reply authors were found.
  - Neither repository has Actions secrets, and CI uses none, so existing workflow logs contain only synthetic test output.
- **User consequence:**
  - Source, tests and the documentation, including this ledger and the audits, are publicly readable.
  - Every push to `main` deploys to production. Main must be verified before each push, because CI no longer runs before a release.
  - A push made while the daily deployment limit is exhausted is not deployed. It has to be redeployed after the limit resets.
  - Production can change between the scheduled release windows. The 20 December jobs verify the deployed revision and hosted behaviour instead of publishing it.
- **Acceptance/evidence:** both repositories return HTTP 200 to an unauthenticated GitHub API read. Vercel reports `link.type=github` and `productionBranch=main` for both projects. The first Git deployment and its hosted checks are recorded with the coordinator's acceptance.
- **Supersession:** amends GL-012's release mechanics: the CLI-only publication and the single release continuation. It keeps the free plan, the ban on paid upgrades and the ban on switching accounts to evade quota. GL-013's background-browser rule is unchanged.
