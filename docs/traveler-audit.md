# Gateleaf traveler audit follow-up

These checks correspond to the first-time traveler audit of 19 December 2026. Use fictional trips and redacted samples. Run `npm run check` for the offline suite. With a provider configured, `npm run test:live` also exercises the document reader with synthetic tickets, hotel confirmations and follow-up messages.

**Coverage correction, 19 December:** this is a regression checklist, not evidence that the whole product is usable. Item 23 originally labeled upload guidance as “Arrive without bookings”; it did not test asking for a trip plan. The later [prompt-first audit](ux-audit-2026-12-19.md) reproduces that failure. Read the [product contract](product-contract.md) and [decision GL-002](decisions.md#gl-002--begin-japan-planning-from-one-prompt) before closing first-use findings. The [original audit](audits/2026-12-19-first-pass.md) is preserved separately.

## Schedule, export and filing

| # | What to try | Expected outcome |
|---|---|---|
| 1 | Replace Tokyo with Osaka on one night and jump to export. | Review shows the date and both hotels. Choose the booking, edit the row or explicitly keep the exception. A draft remains available. |
| 2 | Paste April 14 before April 13. | Review stops the swap. Match written dates only when each line has one distinct destination. Ambiguous dates require editing. |
| 3 | Complete a bank request, then import a schedule and return flight request. | Review the source, wording, date, time and associated copy together. A date alone cannot replace the earlier request. |
| 4 | Correct the schedule after completing a reply. Record another submission. | Earlier completion stays in the history. Review prompts and open requests identify the affected copy. |
| 5 | Enter 浅草寺 and 京都駅. | Both names are visible in the PDF. A failed download displays an explanation beside export. Word is available for unsupported text. |
| 6 | Download a reviewed schedule, edit it and download again. | The prior PDF is marked out of date. The filename includes travel dates and a revision derived from the rows. |
| 7 | Move the departure and final checkout one day earlier. | Preview which plans remain or disappear and apply the schedule change with the new dates. |
| 8 | Enter +81 or reception@maple. as the only contact. | The affected contact is flagged before review. Correct the booking once for its automatically filled rows. |
| 9 | Replace a hotel still mentioned in an activity. | Review the activity, then correct it or confirm that the visit is intentional. |
| 10 | Change both stays and tap outside the mobile editor. | The traveler must confirm discarding changes. |
| 11 | Delete a row or replace activities, visit Checks and return. | Undo restores the most recent reversible schedule change. |
| 12 | Record a submission with the second traveler selected, then repeat it. | Confirm the selected traveler and source revision. An exact duplicate requires a separate acknowledgment. |
| 13 | Draft a bank-statement reply. | The draft addresses the request and leaves room for the traveler to describe what they are providing. |
| 14 | Complete a reply before its deadline. | Completion date and requested cutoff are separate facts. |

The [mobile schedule cases](../tests/e2e/schedule-audit.spec.ts), [filing cases](../tests/e2e/filing-audit.spec.ts), [import replay](../tests/e2e/request-import-live.spec.ts) and [PDF print check](../tests/e2e/intake-audit.spec.ts) exercise these paths. The print check renders the downloaded file without system fonts and checks for visible ink in each Japanese character.

## Travelers and shared progress

| # | What to try | Expected outcome |
|---|---|---|
| 15 | Share an unfinished trip as complete. | A private warning lists open items. Only the traveler's declared progress is shown to the organizer. |
| 16 | Open an invitation on a second account. | Review the organizer alias, trip and sharing terms before joining. The new private workspace explains why it is empty. |
| 17 | Finish the checklist before entering travel dates. | The schedule still shows what is missing alongside checklist progress. |
| 18 | Select a partner, open Filing and return. | The selection persists. The next action names the person it concerns. |
| 19 | Compare the student options before confirming scope. | The standard and university routes are explained with links. Financial items identify whose records to check. |
| 20 | Change an answer that alters the supporting documents. | The traveler can see what needs reconfirmation. Unrelated progress is retained. |
| 21 | Open a print summary and download a checklist. | The summary and named PDF are distinct. The heading names the traveler once. |

See the [two-account journeys](../tests/e2e/collaboration.spec.ts), [organizer journeys](../tests/e2e/organizer.spec.ts) and [progress tests](../tests/traveler-progress.test.ts).

## Starting and returning

| # | What to try | Expected outcome |
|---|---|---|
| 22 | Open the landing site locally or with a configured HTTPS workspace. | Start a trip and Sign in lead to the app. An unconfigured public host remains in preview. The page states the Japan and New Delhi scope. |
| 23 | Inspect upload guidance before choosing documents (the original narrow regression). | Guidance explains what to upload, what to keep offline and where AI review sends the input. This does **not** cover planning with no bookings; that remains open in UX-01/UX-05/UX-06 of the current audit. |
| 24 | Compare the sample files with the example trip. | The sample files require sign-in for AI review. The prepared example works as a guest. |
| 25 | Supply a note with two hotels, with or without a separate voucher. | Review dated stays individually. The multi-stay warning clears once all nights have unambiguous coverage with a contact and property. |
| 26 | Review an uncertain date and add a second pasted source. | The warning names and links to the field. Repeated source controls distinguish the entries. |
| 27 | Inspect a full-page image before sending. | Zoom, move and draw boxes on a copy. The chooser also explains preparing PDFs externally or using a screenshot or text. |
| 28 | Extend storage, download a backup, then restore it. | The extension survives reload. Restore previews a separate private copy. Original uploads, sharing and review approvals are excluded. |
| 29 | Register with and without the recovery option. | The first flow shows a one-time code. The second allows generation later in Account. |

See the [intake and backup journeys](../tests/e2e/intake-audit.spec.ts), [redaction and retry coverage](../tests/e2e/reader.spec.ts), [expiry scenarios](../tests/e2e/retention-audit.spec.ts) and [persistence checks](../tests/e2e/persistence.spec.ts). The expiry scenario simulates an open browser tab after deletion. No real paperwork or authority submission is involved.
