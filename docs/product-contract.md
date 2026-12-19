# Gateleaf product contract

Amended again on 19 December 2026 after the user rejected a generic first-week result and static loader without questions about missing trip context. Read [the decision ledger](decisions.md), especially GL-026–GL-030, for rationale, supersession and local acceptance. The earlier 13-issue release was accepted locally under GL-025; its [acceptance report](ux-fixes-2026-12-19.md) remains historical evidence for that revision. GL-030 closes local browser/live-provider acceptance of the context-first flow and its refresh on localhost 3026, as recorded in the [context-first report](context-first-planning-2026-12-19.md). Production publication remains separate and subject to the existing free-plan release window.

## Current implementation

Gateleaf begins a provisional Japan leisure-trip planning flow from a prompt and separately prepares travel paperwork from facts the traveler already has. A fresh visitor enters Plan without an account, upload or exact dates. The context-first flow now served on localhost 3026 extracts the supplied trip brief, collects missing core answers and requests review before generating an outline; the report records its exact runtime separately from production. Documents remains the evidence workflow: it extracts selected fields from redacted flight confirmations, hotel vouchers, dated plans and paperwork requests. Checks, Schedule, Travelers and Filing compare facts, assemble a Schedule of Stay, track checklists and preserve submitted copies and follow-up.

The Documents notes box remains an evidence input. Clear requests for a new trip offer a planning path carrying the original text; they do not relax the reader's prohibition on invented facts. Plan uses the configured provider first to extract explicitly supplied context and, after the traveler reviews the brief, to suggest numbered days, assumptions and at most two non-redundant follow-up questions. Each day carries an overnight base and a rough per-person ₹ estimate, with rail advice and practical tips. A deterministic check of places, routes, the summary and booking wording triggers one targeted repair; anything unresolved is flagged on the affected day (GL-034–GL-036). Refinement includes the currently visible outline, including saved day edits. There is no browsing, geolocation, booking, live availability/price verification, visa submission or visa decision service. The traveler reviews evidence and independently signs, prints and submits paperwork.

The personalized checklist is limited to the documented ordinary Indian passport, adult tourism, self-funded, New Delhi route without a guarantor. Do not imply that every family, nationality, filing office or travel purpose has an equivalent supported checklist. Confirm rule changes against the official sources before changing that content; the app does not continuously monitor policy changes.

Guests can plan, explore the fictional example, enter known details or build a checklist. Planning drafts and unconfirmed notes that pass the current privacy check can recover in the same browser tab for up to 24 hours after the latest recovery write. This browser copy excludes raw files, confirmed facts, source excerpts and credentials; it is not a full guest-trip backup. Files must be selected again after reload, and closing/clearing the tab or unavailable browser storage can prevent recovery. Signing in saves supported drafts through the encrypted private workspace; wait for Draft saved. AI evidence review still requires sign-in. Its continuation explicitly asks the user to review the pending input before sending it to the provider.

Sources: [planner](../src/components/Planner.tsx), [context questions](../src/components/PlanningQuestions.tsx), [planning wait](../src/components/PlanningProgress.tsx), [planning boundary](../src/lib/ai/planning.ts), [reader instructions](../src/lib/ai/schema.ts), [intake](../src/components/Documents.tsx), [draft recovery](../src/lib/draft-recovery.ts), [operations](operations.md).

## Accepted requirement: start with one prompt

**Status: implemented and accepted locally under GL-030; hosted acceptance remains outstanding. Decisions GL-002 and GL-026–GL-030.** GL-017–GL-025 preserve the previous outline-first implementation and its local evidence. GL-026 supersedes its response order and automatic seven-day starting assumption for the new first-use flow.

A person must be able to begin with a request such as “Help me plan a journey to Japan,” without first possessing or uploading bookings. The first response must make useful progress or ask a necessary, understandable follow-up. Unknown dates or missing documents are normal starting conditions, not failed document extractions.

The entry experience must:

- Recognize planning intent separately from reviewing existing evidence.
- Let the traveler begin without an upload and explain when documents become useful later.
- Allow uncertainty. Ask only what is needed for the next useful step, and make clear what can remain unknown.
- Preserve the request and answers across a failed attempt and its recovery; explain any save or account requirement before the traveler risks losing work.
- Explain errors in terms of the attempted task and offer a working next action. Repeatedly asking for a clearer file does not recover a request to create a plan.
- Keep suggestions, assumptions and incomplete plans distinct from confirmed booking facts. Never invent a hotel confirmation, contact, price, availability or filing requirement and present it as evidence.

The current adopted sequence is:

1. Read the prompt into a small trip brief containing timing, duration, companions, departure, interests, budget and pace. Extract supplied details without inventing dates, a first week, solo travel or a starting location. Missing values stay empty; the extraction response is not an itinerary.
2. Ask only missing core details—timing, duration and companions—one compact question at a time. Dates can be flexible, a month/season or a valid exact range. “Not sure yet” is a valid deliberate answer, not a failure. A general group description is enough; no traveler names or identity documents are required. Changing the companion category clears an incompatible earlier group description.
3. Show an editable brief. Already supplied answers must not be requested again, and “Already in your brief” must not claim that recovered questionnaire answers came from the original prompt. Offer departure city, interests, budget and pace as optional additions. The traveler enters any starting city manually; the app does not discover their location.
4. Generate only after the explicit **Build my Japan plan** action. Keep flexible timing and an uncertain party uncertain. If the traveler explicitly leaves trip length undecided, the generated draft may suggest a starting length, prominently labeled as a suggestion. Retain supplied preferences and allow refinement afterwards.

A valid supplied exact range can establish inclusive trip length when duration is missing, whether written as ISO dates or in the traveler's words ("3 to 13 April 2027", "3/4/2027 – 13/4/2027" in Indian day/month order; a missing year means the next occurrence). Approximate, partial or ambiguous dates are not guessed. Do not silently replace an explicitly supplied duration. The custom length control accepts whole numbers from 1–365 days. The generated outline remains limited to 21 consecutive numbered days; a longer stated trip remains intact in the brief, with a clear disclosure that this draft covers at most its first 21 days. Date-span differences remain visible for review. The draft limit is not a reason to relabel a longer trip as a 21-day trip.

During a real request, distinguish understanding the brief from generating or refining an itinerary. Use the painted travel artwork with gentle motion, the stage that is actually running, each day as it is written, the supplied context as tidy labels, elapsed waiting time and a working Stop action (GL-037). Rotating lines are labelled tips, not progress. Keep the loader and Stop visible. Timed messages are not backend milestones: do not claim location detection, live searches, booking checks, percentage completion or finished work without actual evidence. Honor reduced motion and keep slow/failure recovery understandable. Existing provider configuration is reused, with no silent fallback.

**Historical implementation, superseded by GL-026 for the new first-use flow:** the 13-issue design had a dedicated Plan section, a useful provisional outline before optional follow-up, and a separate Documents path. When duration was unknown, the provider was instructed to suggest a seven-day first visit and disclose the assumption; outlines were limited to 21 consecutive numbered days. Dates remained unknown until supplied. Its tests established that a prompt could produce, refine, download and recover an outline; they did not establish that the outline was sufficiently personalized before generation or that the wait was understandable. Retain that evidence as evidence of its recorded revision, not proof that the latest complaint is resolved.

Adding ideas to Schedule requires an explicit action and a proposed arrival date. It creates unreviewed activity rows, one concise definite line per day from that day's own words, and manually attributed draft dates. Accommodation/contact cells stay blank unless a confirmed stay already covers that night (GL-048 amends GL-018). It does not create flight/stay evidence or change confirmed travel dates. An existing schedule cannot be overwritten by this conversion. A suggested plan is never a reviewed filing document.

The privacy detector checks planning input, the seven context fields, follow-up/context and pending notes. Carry eligible answers and the brief's association with its prompt through the existing draft recovery and account-save boundaries; do not silently reuse a previous prompt's brief after the original request changes. When the detector flags sensitive identifiers or financial material, the app blocks recovery caching, workspace saving and the applicable AI request; the unfinished text remains in the current page for correction. Detection is partial and does not make unredacted material safe. The browser recovery copy uses tab storage, not server encryption; signed-in saved records use the existing encrypted store. Recovery and queued autosave results must remain bound to the owning account and trip. Local acceptance includes these context extensions and their regression coverage; the existing 24-hour recovery limit and raw-file exclusions remain unchanged. A new real Google sign-in roundtrip was not part of this acceptance.

The document-first default is superseded as the required product entry experience. The evidence reader's no-invention and review rules remain active; implementing planning must not weaken them. See GL-001 through GL-004.

## Accepted requirement: an embassy-ready Japan visa itinerary

**Status: implemented on the visa-itinerary work stream with a local live-provider walkthrough (GL-048–GL-050); acceptance on the merged served revision and hosted acceptance remain outstanding.**

The Schedule is the **Japan visa itinerary (Schedule of Stay)**. Its export keeps the four official columns (Date, Activity Plan, Contact, Accommodation), fits 10–14 definite days on one or two pages, prints a repeated hotel as “Same as above” and stays marked DRAFT until reviewed. **Make it embassy-ready** must:

- Show every proposed change for the traveler to accept or reject, apply nothing without that action, and leave the schedule unreviewed afterwards.
- Send only activity text to the configured provider, after the privacy detector, origin and admission checks. Offer a rewritten line only when it is definite and names no place, number or time absent from that day's text, and does not reverse a journey.
- Fill accommodation and contact only from the single confirmed stay covering that night, never from AI, and never replace the traveler's own entry.
- Keep unfilled nights, overlapping stays and refused lines visible. Say plainly when the rewrite is unavailable.

The private checklist PDF uses the same type and header, real check boxes, print/carry/confirm groups and each item's official source, and is named from the traveler's alias.

## Existing promises to preserve

- **Truthful review:** proposed extracted fields retain source evidence; a reviewed export must not conceal unresolved conflicts. Draft output remains identifiable.
- **Private paperwork:** no raw uploads are retained. Saved confirmed facts and excerpts are private; users need clear retention and backup information.
- **Separate travelers:** managed people within one account and invited adults in separate accounts are different relationships. While the organizer shares, invited travelers see the organizer's plan, flight dates, stays and Schedule of Stay days read-only, and can copy them into their own trip. Each person's documents, excerpts, checklist answers, personal details, filing records and recovery data stay private (GL-041). The organizer can stop sharing.
- **Predictable persistence:** identify guest-only and unsaved states, preserve saved drafts, and explain destructive actions and expiry. A dated trip is kept until 30 days after it ends, and never less than 30 days after the last save; an undated trip is kept 90 days. Show the date and reason, and warn a week ahead (GL-042).
- **Welcoming sign-up:** new visitors and invited partners start with account creation, Google first where it is enabled. "Welcome back" is only for an explicit sign-in. Google sign-in must work where popups are blocked (GL-043, GL-044).
- **Local account boundaries:** signing out of or deleting Gateleaf must not sign out other applications or delete the shared identity.
- **Provisional, outline-only sharing:** a plan PDF, share-sheet message or link carries only the provisional outline with its "no bookings are confirmed" note. It never includes the request, brief answers, documents, people or account data. A link needs a signed-in owner of a saved trip, shows its end date, can be stopped and ends with its trip (GL-051–GL-053).
- **Honest availability:** pricing plans, unimplemented capabilities and release status must be labeled accurately. A queued or quota-blocked deployment is not live.

Implementation details and limits are recorded in GL-003 through GL-013, their GL-017–GL-030 amendments, the 19 December ICP user-test amendments (GL-031 onward; GL-041–GL-044 cover sharing, retention and sign-in), and the linked operations guide. Save feedback must distinguish the fictional example, guest tab and saved private trip. Schedule guidance must support the selected task while labeling live filing requests as trip-wide reminders. Export feedback shows readable dates/day counts; identifying revisions may remain in filenames, which otherwise read as dates (GL-049).

## UX acceptance gate

Before calling a release usable or closing a first-use finding:

1. Write the user goal before following the existing controls. Include a fresh visitor with only a general Japan request, no bookings, unknown dates and no account. Also cover someone with known dates, someone with existing evidence, and a returning traveler correcting saved work.
2. Exercise the actual UI with natural-language inputs. For a model-dependent path, test the configured live provider as well as deterministic fixtures. State any provider outage or untested path explicitly; it does not count as a pass.
3. Record the URL, served revision, checkout revision, time, guest/signed-in state, exact synthetic input, observed result and limitations. Verify the running build rather than assuming it matches Git.
4. Inspect whether the user reached a useful result, understood the next action and could recover without losing input. Check narrow and desktop layouts and the output the traveler would actually use.
5. Keep automated regression results, an agent walkthrough and an observed human study separate. None alone justifies “all UX is good.” Do not count a known sample walkthrough as success for open-ended planning.
6. Record remaining gaps with an owner or next action. Only mark a finding fixed after repeating its original scenario on the changed served revision.

For the context-first replacement, acceptance must additionally show that a vague Japan prompt reaches meaningful missing-context questions before any itinerary request, supplied details skip redundant questions, flexible/unsure choices remain usable, and final generation requires review and an explicit action. Check editable companions, exact/partial dates, a longer-than-21-day trip, answer recovery, changed-request invalidation, account/privacy boundaries and final-output fidelity to the chosen brief. Observe the real wait, cancellation and failure recovery at narrow and desktop widths with keyboard and reduced motion. A successful model response alone does not close this complaint. The [context-first report](context-first-planning-2026-12-19.md) closes local acceptance under this gate with configured-provider walkthroughs and regression results, distinguishing 79 unique browser cases passing across full/focused runs from a single clean full-suite run. Repeat the relevant user goals on the eventual exact hosted READY build; local acceptance does not establish independently verified travel suggestions or human usability results.

Use synthetic data and background browser tools throughout. Do not focus, activate, relaunch or switch the user's browser. The [pilot protocol](pilot.md) supplies human-study targets, not evidence that those targets have already been met.
