# Gateleaf product contract

Amended 19 December 2026 after the user authorized fixing all 13 UX findings. Read [the decision ledger](decisions.md) for rationale, sources and supersession. “Implemented” below describes the current working source. Local integrated acceptance is complete under GL-025; production publication remains scheduled. Consult the [acceptance report](ux-fixes-2026-12-19.md) and release coordinator for tested and hosted revisions.

## Current implementation

Gateleaf starts a provisional Japan leisure-trip outline from a prompt and separately prepares travel paperwork from facts the traveler already has. A fresh visitor enters Plan without an account, upload or exact dates. Documents remains the evidence workflow: it extracts selected fields from redacted flight confirmations, hotel vouchers, dated plans and paperwork requests. Checks, Schedule, Travelers and Filing compare facts, assemble a Schedule of Stay, track checklists and preserve submitted copies and follow-up.

The Documents notes box remains an evidence input. Clear requests for a new trip offer a planning path carrying the original text; they do not relax the reader's prohibition on invented facts. Plan uses the configured provider to suggest numbered days, assumptions and at most two follow-up questions. Refinement includes the currently visible outline, including saved day edits. There is no browsing, booking, live availability/price verification, visa submission or visa decision service. The traveler reviews evidence and independently signs, prints and submits paperwork.

The personalized checklist is limited to the documented ordinary Indian passport, adult tourism, self-funded, New Delhi route without a guarantor. Do not imply that every family, nationality, filing office or travel purpose has an equivalent supported checklist. Confirm rule changes against the official sources before changing that content; the app does not continuously monitor policy changes.

Guests can plan, explore the fictional example, enter known details or build a checklist. Planning drafts and unconfirmed notes that pass the current privacy check can recover in the same browser tab for up to 24 hours after the latest recovery write. This browser copy excludes raw files, confirmed facts, source excerpts and credentials; it is not a full guest-trip backup. Files must be selected again after reload, and closing/clearing the tab or unavailable browser storage can prevent recovery. Signing in saves supported drafts through the encrypted private workspace; wait for Draft saved. AI evidence review still requires sign-in. Its continuation explicitly asks the user to review the pending input before sending it to the provider.

Sources: [planner](../src/components/Planner.tsx), [planning boundary](../src/lib/ai/planning.ts), [reader instructions](../src/lib/ai/schema.ts), [intake](../src/components/Documents.tsx), [draft recovery](../src/lib/draft-recovery.ts), [operations](operations.md).

## Accepted requirement: start with one prompt

**Status: implemented and accepted locally; hosted publication remains scheduled. Decisions GL-002 and GL-017–GL-025.** The original GL-002 record preserves why the earlier document-first implementation failed.

A person must be able to begin with a request such as “Help me plan a journey to Japan,” without first possessing or uploading bookings. The first response must make useful progress or ask a necessary, understandable follow-up. Unknown dates or missing documents are normal starting conditions, not failed document extractions.

The entry experience must:

- Recognize planning intent separately from reviewing existing evidence.
- Let the traveler begin without an upload and explain when documents become useful later.
- Allow uncertainty. Ask only what is needed for the next useful step, and make clear what can remain unknown.
- Preserve the request and answers across a failed attempt and its recovery; explain any save or account requirement before the traveler risks losing work.
- Explain errors in terms of the attempted task and offer a working next action. Repeatedly asking for a clearer file does not recover a request to create a plan.
- Keep suggestions, assumptions and incomplete plans distinct from confirmed booking facts. Never invent a hotel confirmation, contact, price, availability or filing requirement and present it as evidence.

The user authorized implementation of all 13 observed gaps. The adopted design now has a dedicated Plan section, a useful provisional outline before optional follow-up, and a separate Documents path. When duration is unknown, the provider is instructed to suggest a seven-day first visit and disclose the assumption; outlines are limited to 21 consecutive numbered days. Dates remain unknown until the traveler supplies them. Existing provider configuration is reused, with no silent fallback. These are recorded implementation choices, not evidence of universal travel coverage or completed human usability testing.

Adding ideas to Schedule requires an explicit action and a proposed arrival date. It creates unreviewed activity rows with blank accommodation/contact cells and manually attributed draft dates. It does not create flight/stay evidence or change confirmed travel dates. An existing schedule cannot be overwritten by this conversion. A suggested plan is never a reviewed filing document.

The privacy detector checks planning input, follow-up/context and pending notes. When it flags sensitive identifiers or financial material, the app blocks recovery caching, workspace saving and the applicable AI request; the unfinished text remains in the current page for correction. Detection is partial and does not make unredacted material safe. The browser recovery copy uses tab storage, not server encryption; signed-in saved records use the existing encrypted store. Recovery and queued autosave results must remain bound to the owning account and trip.

The document-first default is superseded as the required product entry experience. The evidence reader's no-invention and review rules remain active; implementing planning must not weaken them. See GL-001 through GL-004.

## Existing promises to preserve

- **Truthful review:** proposed extracted fields retain source evidence; a reviewed export must not conceal unresolved conflicts. Draft output remains identifiable.
- **Private paperwork:** no raw uploads are retained. Saved confirmed facts and excerpts are private; users need clear retention and backup information.
- **Separate travelers:** managed people within one account and invited adults in separate accounts are different relationships. Invitations share declared progress, not another person's private paperwork.
- **Predictable persistence:** identify guest-only and unsaved states, preserve saved drafts, and explain destructive actions and expiry.
- **Local account boundaries:** signing out of or deleting Gateleaf must not sign out other applications or delete the shared identity.
- **Honest availability:** pricing plans, unimplemented capabilities and release status must be labeled accurately. A queued or quota-blocked deployment is not live.

Implementation details and limits are recorded in GL-003 through GL-013, their GL-017–GL-024 amendments, and the linked operations guide. Save feedback must distinguish the fictional example, guest tab and saved private trip. Schedule guidance must support the selected task while labeling live filing requests as trip-wide reminders. Export feedback shows readable dates/day counts; identifying revisions may remain in filenames.

## UX acceptance gate

Before calling a release usable or closing a first-use finding:

1. Write the user goal before following the existing controls. Include a fresh visitor with only a general Japan request, no bookings, unknown dates and no account. Also cover someone with known dates, someone with existing evidence, and a returning traveler correcting saved work.
2. Exercise the actual UI with natural-language inputs. For a model-dependent path, test the configured live provider as well as deterministic fixtures. State any provider outage or untested path explicitly; it does not count as a pass.
3. Record the URL, served revision, checkout revision, time, guest/signed-in state, exact synthetic input, observed result and limitations. Verify the running build rather than assuming it matches Git.
4. Inspect whether the user reached a useful result, understood the next action and could recover without losing input. Check narrow and desktop layouts and the output the traveler would actually use.
5. Keep automated regression results, an agent walkthrough and an observed human study separate. None alone justifies “all UX is good.” Do not count a known sample walkthrough as success for open-ended planning.
6. Record remaining gaps with an owner or next action. Only mark a finding fixed after repeating its original scenario on the changed served revision.

Use synthetic data and background browser tools throughout. Do not focus, activate, relaunch or switch the user's browser. The [pilot protocol](pilot.md) supplies human-study targets, not evidence that those targets have already been met.
