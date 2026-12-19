# Gateleaf product contract

Recorded 19 December 2026. Read [the decision ledger](decisions.md) for rationale, sources and implementation status. This contract describes both current behavior and accepted work; those are deliberately labeled separately.

## Current implementation

Gateleaf prepares Japan travel paperwork from facts the traveler already has. It extracts selected fields from redacted flight confirmations, hotel vouchers, dated plans and paperwork requests. It compares dates and stays, helps assemble a Schedule of Stay, tracks each person's checklist and preserves the traveler's own account of submitted copies and follow-up.

The current notes box is an evidence input, not a conversational planner. The reader is explicitly instructed not to invent a trip or activities. The user reviews extracted facts and independently signs, prints and submits paperwork. There is no booking, live reservation monitoring, visa submission or visa decision service.

The personalized checklist is limited to the documented ordinary Indian passport, adult tourism, self-funded, New Delhi route without a guarantor. Do not imply that every family, nationality, filing office or travel purpose has an equivalent supported checklist. Confirm rule changes against the official sources before changing that content; the app does not continuously monitor policy changes.

Guests can use the prepared example, enter known details manually or build a checklist. Guest work and unconfirmed uploads/notes do not survive a page reload. AI evidence review and persistent trips require an account. These facts describe the implementation; they are not an endorsement of its first-use experience.

Sources: [README](../README.md), [reader instructions](../src/lib/ai/schema.ts), [intake](../src/components/Documents.tsx), [operations](operations.md).

## Accepted requirement: start with one prompt

**Status: accepted, not implemented. Decision GL-002.**

A person must be able to begin with a request such as “Help me plan a journey to Japan,” without first possessing or uploading bookings. The first response must make useful progress or ask a necessary, understandable follow-up. Unknown dates or missing documents are normal starting conditions, not failed document extractions.

The entry experience must:

- Recognize planning intent separately from reviewing existing evidence.
- Let the traveler begin without an upload and explain when documents become useful later.
- Allow uncertainty. Ask only what is needed for the next useful step, and make clear what can remain unknown.
- Preserve the request and answers across a failed attempt and its recovery; explain any save or account requirement before the traveler risks losing work.
- Explain errors in terms of the attempted task and offer a working next action. Repeatedly asking for a clearer file does not recover a request to create a plan.
- Keep suggestions, assumptions and incomplete plans distinct from confirmed booking facts. Never invent a hotel confirmation, contact, price, availability or filing requirement and present it as evidence.

The user has adopted this entry requirement, not a particular chat layout, wizard, question sequence, model or storage design. Those implementation choices remain proposed until explicitly recorded as adopted. Do not advertise a functioning general planner while only the existing document reader is available.

The document-first default is superseded as the required product entry experience. The evidence reader's no-invention and review rules remain active; implementing planning must not weaken them. See GL-001 through GL-004.

## Existing promises to preserve

- **Truthful review:** proposed extracted fields retain source evidence; a reviewed export must not conceal unresolved conflicts. Draft output remains identifiable.
- **Private paperwork:** no raw uploads are retained. Saved confirmed facts and excerpts are private; users need clear retention and backup information.
- **Separate travelers:** managed people within one account and invited adults in separate accounts are different relationships. Invitations share declared progress, not another person's private paperwork.
- **Predictable persistence:** identify guest-only and unsaved states, preserve saved drafts, and explain destructive actions and expiry.
- **Local account boundaries:** signing out of or deleting Gateleaf must not sign out other applications or delete the shared identity.
- **Honest availability:** pricing plans, unimplemented capabilities and release status must be labeled accurately. A queued or quota-blocked deployment is not live.

Implementation details and limits are recorded in GL-003 through GL-013 and the linked operations guide.

## UX acceptance gate

Before calling a release usable or closing a first-use finding:

1. Write the user goal before following the existing controls. Include a fresh visitor with only a general Japan request, no bookings, unknown dates and no account. Also cover someone with known dates, someone with existing evidence, and a returning traveler correcting saved work.
2. Exercise the actual UI with natural-language inputs. For a model-dependent path, test the configured live provider as well as deterministic fixtures. State any provider outage or untested path explicitly; it does not count as a pass.
3. Record the URL, served revision, checkout revision, time, guest/signed-in state, exact synthetic input, observed result and limitations. Verify the running build rather than assuming it matches Git.
4. Inspect whether the user reached a useful result, understood the next action and could recover without losing input. Check narrow and desktop layouts and the output the traveler would actually use.
5. Keep automated regression results, an agent walkthrough and an observed human study separate. None alone justifies “all UX is good.” Do not count a known sample walkthrough as success for open-ended planning.
6. Record remaining gaps with an owner or next action. Only mark a finding fixed after repeating its original scenario on the changed served revision.

Use synthetic data and background browser tools throughout. Do not focus, activate, relaunch or switch the user's browser. The [pilot protocol](pilot.md) supplies human-study targets, not evidence that those targets have already been met.
