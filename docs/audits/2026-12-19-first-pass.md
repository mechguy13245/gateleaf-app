> Historical first-pass audit, archived into this repository on 19 December 2026. Findings below describe the earlier run, before its fixes. Consult [the follow-up](../traveler-audit.md) and [the current prompt-first audit](../ux-audit-2026-12-19.md) for later evidence. Original machine-local artifact links are preserved and are not available in a fresh clone.

# Gateleaf | First-time traveler audit

**19 December 2026 · Local app and landing page · Desktop and 390 × 844 mobile layout**

**My decision as a traveler** — I would use Gateleaf to organize the trip. I would still put the bookings and the final download side by side before trusting a single “reviewed” label. The app let me print a hotel in the wrong city, then answer the wrong request from the filing office.

## The four problems I would fix before inviting people to rely on it

### 1. “You spotted the wrong hotel. Why did you let me print it as reviewed?”

I uploaded separate Tokyo and Kyoto bookings, then changed the first night's accommodation from Apricot Hotel Tokyo to Apricot Hotel Osaka. Checks caught the mismatch. Jump to export showed an ordinary checkbox with no mention of either city. I checked it, got “Your reviewed schedule is ready to download” and downloaded a regular PDF while Checks still showed one outstanding item. The first row paired Osaka with the Tokyo contact. A separate mobile run reproduced the same path to Download PDF.

**What I needed** — Show the conflicting sources and the date beside Download. Let me choose the correct hotel or explicitly confirm a legitimate exception. Keep a draft available while I decide.

### 2. “My Tuesday activity landed on Wednesday.”

In Paste daily plans, I put “14 Apr: Train to Kyoto” on line two and “13 Apr: Visit Asakusa and Ueno, Tokyo” on line three. The preview did show the mismatch. The app takes lines in order, even when they contain dates. It counted 5 of 5 days filled and said the dates ran in order. The reviewed file printed April 13 beside an April 14 activity and vice versa. A second test reproduced this on mobile.

**What I needed** — Highlight explicit date conflicts before applying. Give me a choice to match the written dates or fix the affected lines. Skip any automatic reordering when dates are ambiguous.

**See what got printed** — [Reviewed file with both problems](/Users/mymacs/arush/mukesh/reports/gateleaf-audit-2026-12-19/fictional-schedule-with-conflicts.pdf) · [Corrected file after manual edits](/Users/mymacs/arush/mukesh/reports/gateleaf-audit-2026-12-19/fictional-schedule-corrected.pdf). Both use fictional data. The original downloads had the same name.

### 3. “The new deadline is attached to the old request.”

I finished a bank-statement request due December 22. In Filing → Import message, I pasted a new request for a corrected schedule and updated return flight confirmation by **3 pm IST on December 24**. The AI picked out the new deadline. It warned that a field could not be verified, without naming the field. The confirmation screen offered the deadline only. I selected December 24, confirmed and went back to Filing.

The panel now said **5 days left · 24 Dec** above a request for the bank statement **by December 22**. The old reply was flagged as stale. Preparing a fresh one still quoted the old bank request and omitted both newly requested documents. I had to edit the request manually. This was observed in one live AI import. The precise extraction may vary.

[See the conflicting dates and regenerated reply on one screen](/Users/mymacs/arush/mukesh/reports/gateleaf-audit-2026-12-19/mixed-deadlines.png)

**What I needed** — Show the new request, deadline, time and source together. If the request text is missing, ask me to supply it before combining anything with an earlier request. Let me choose “New request” or “Update existing request.”

### 4. “I already dealt with that. Why is it due again?”

Two routes produced the same uncertainty about what I had actually completed.

- In the example, I completed a schedule follow-up for Dev’s first copy, recorded a corrected second copy, and entered a new bank request under that copy. The app says requests apply to the trip. The first copy now showed the new request, and its prior completion was no longer visible. After I finished Copy 2 the next step still pointed to Copy 1, with no copy number in the reminder.
- In my signed-in trip I saved a reply, marked the follow-up completed outside Gateleaf, and verified that status after signing back in. Removing one hotel source correctly flagged a two-night gap. It also brought back the deadline, and the completion checkbox was now empty and disabled. The original submitted schedule was still preserved.

**What I needed** — Keep a dated record of each completed action. Show “Review needed after a change” separately from “Still waiting for your reply.” Include the person, request and copy on every reminder.

## Where I could lose work or use the wrong document

| # | What happened in the app | What would have helped |
|---|---|---|
| 5 | I entered 浅草寺 and 京都駅 in daily plans. Download PDF produced no new file. The font error appeared above the visible area while the bottom still said “Reviewed PDF saved.” Word preserved both names. Changing to English let me download a new PDF. | Support Japanese text. Until then, identify affected rows beside Download and offer the working Word option there. |
| 6 | “Reviewed PDF saved” remained beside “Changed PDF page 1” and, in some states, “Draft only.” In the example the saved PDF ended Jan 14 and the working schedule ended Jan 15. My two reviewed downloads were both named Gateleaf-Schedule.pdf. | Label the last export with its dates and revision, clearly mark it out of date after edits, and give each download a distinguishable name. |
| 7 | I shortened a March 11–19 stay to March 11–18 and changed checkout too. Checks said every night was covered while asking for lodging on the new departure day. The schedule still had March 19. “Use confirmed dates & stay” → “Use these rows” fixed it. | Offer the schedule update in the date-change screen. Preview which plans would be kept, removed or moved before showing lodging warnings. |
| 8 | I entered just `+81` and `reception@maple.` as hotel contacts. They repeated across all seven nights. Checks said “Your details agree” and the reviewed download became available. | Flag obvious fragments next to the hotel contact. Let me correct them once for every night. |
| 9 | Replacing a hotel updated the lodging and contact but left the old hotel in the activity saying “train to Hotel Dawn.” Checks said “Your details agree.” | Point me to activities that still mention the old hotel after a replacement. |
| 10 | On mobile, I edited both hotel contacts in Edit stays, then tapped the narrow dimmed area outside the dialog. It closed immediately. Reopening showed both old contacts. | Keep my unsaved edits or ask before discarding a changed form. |
| 11 | I removed a day, followed Review checks and came back. Undo schedule change had vanished. Replacing a set of daily activities and visiting Checks did the same. | Keep the last undo available across tabs, especially when the app sends me there. |
| 12 | With Dev selected, Record a submission opened on Meera. The copy becomes uneditable once saved. Two identical submissions for Dev on the same date also created separate permanent copies without a duplicate warning. | Carry the selected traveler into Filing, show who and which revision I’m about to record, and warn about exact duplicates. |
| 13 | A draft reply to a bank-statement request repeated the request and mentioned a previous Schedule of Stay. On an older copy it also raised a departure discrepancy. It gave me no useful place to explain the bank document. | Keep the reply specific to the requested documents. Ask what I’m providing before claiming I’ve included anything. |
| 14 | I checked completion on December 19. The card read “Marked complete · 22 Dec 2026.” The displayed date was the deadline. With a different request it showed December 24 instead. | Show “Completed Dec 19” and “Due Dec 22” as separate facts. Retain an explicit cutoff time and zone when supplied. |

## Where my family and I could misunderstand progress

| # | What happened in the app | What would have helped |
|---|---|---|
| 15 | I accepted a private invitation on a second account. With no dates, no documents and three checks open, I tapped Share as complete. After refreshing, the organizer saw “Complete.” | Say “Marked complete by traveler” and warn me privately about open items before sharing. Keep the details private. |
| 16 | The invitation asked “Join this trip?” without showing who invited me or which trip. After joining, I saw a blank trip with dates to confirm. I had to work out that I needed to enter my own details. | Show the organizer alias, trip name and what is shared before acceptance. Give a one-sentence explanation of the empty workspace after joining. |
| 17 | Two travelers could both reach 9/9 with dates unconfirmed and an empty schedule. Only the expanded print summary made the draft status clear. | Pair “Checklist 9/9” with “Schedule still missing.” The app already explains that the check marks are self-reported. |
| 18 | I selected Partner, who still had an unanswered passport question. The banner said “Next on Student’s list.” Coming back from Filing changed my selection to Student. | Keep the person I selected and identify any trip-wide recommendation explicitly. |
| 19 | I had to confirm self-funding before the standard student list showed bank statements, student consent and parent or spouse financial records. I couldn’t tell whose statements to bring or how to choose the separate university list. | Identify whose record each item refers to. Put the route choice with the question and keep the official guidance link nearby. |
| 20 | I marked bank statements done, switched to having an income tax return, then back to No ITR. Statements reappeared unchecked. Other progress remained. | Explain which item needs reconfirmation when I change an answer. |
| 21 | “Print list for Partner” expanded a summary. A different button, Download private checklist, produced a PDF. The default PDF heading repeated “Traveler 1 / Traveler 1.” | Use “See what to print” for the summary and “Download Partner’s checklist (PDF)” for the file. |

## Where I could get stuck starting or returning

| # | What happened in the app | What would have helped |
|---|---|---|
| 22 | The landing demo showed three useful consequences of changing a flight. The next step opened an early-access email. The FAQ confirms preview access. I had to open the app directly to start my own trip. | Treat this as an intentional prelaunch boundary. When access opens, give eligible visitors Start a trip and returning travelers Sign in. State the Japan and New Delhi scope up front. |
| 23 | At desktop size I could select files before seeing the privacy warning, the narrower applicant scope or the later instruction to keep passports and financial records offline. “Add your documents” left me guessing which ones. | Put “Start with flight and hotel bookings. Keep passports and bank records offline” above the chooser. Explain what AI receives there. |
| 24 | “Review with AI” changed to “Sign in to review” only after I supplied material. “Load sample files” also led to sign-in for review. “Explore an example” let me try a prepared trip as a guest. | Say which option works without an account before I invest time. My masked notes did survive sign-up. |
| 25 | A single note with two hotels produced correct flight dates and a multiple-stay warning, but no dated stays. Kyoto appeared as “Draft accommodation.” After I followed the instruction and supplied one PDF and one PNG, all four nights matched and the upload warning still told me to do it again. | Let me split the note into two stays or provide a direct path to add them. Mark the old warning resolved once coverage is complete. |
| 26 | Both the built-in sample and the new follow-up said “A field could not be verified” without identifying the field. My two pasted sources had identical “Remove Pasted notes” controls. | Name the missing field, link to its editor and distinguish sources by type and date. |
| 27 | I could hide a passenger name and booking code in text. With a PDF, I had to remove it and paste text or make a screenshot. A full-page image was small in the redaction dialog and I saw no zoom control. | Explain the different options before selection. Provide a larger view for checking what will be sent. |
| 28 | The April trip was marked for deletion on January 18 unless edited. Help explains the 30-day policy. My trips → Download gave a plain-text warning and a JSON archive. I found no way to bring that file back into the app. | Offer a clear way to extend storage intentionally, explain what is recoverable, and label the backup format before download. I did not wait for expiry. |
| 29 | Sign-up suggested getting a recovery code later in the account menu. Forgot password explained that without the code or password I could lose access. Recovery worked when I generated and saved the code first. | Offer to save the code as part of the first successful sign-up, with a clear option to defer. |

## What worked and should stay

- The overnight trip correctly distinguished leaving Delhi on April 11 from arriving in Tokyo on April 12. Separate hotel files filled every overnight row, including a same-day hotel change. The departure night stayed blank.
- The built-in sample detected the January 13 versus 14 departure conflict. Preview fix let me move the departure activity, fill the freed day and download a clearly marked draft.
- Guests could build a checklist before booking. The app offered guidance for a different filing office and stopped duplicate local traveler aliases.
- The second account saw shared progress and its own empty workspace. The original bookings and filing history did not appear there. Password reset, sign-out, return visits, trip deletion and account deletion worked in these runs.
- After a post-filing edit, the original submission remained readable and the comparison showed the exact changed day. Outdated response downloads were blocked until review. The new reply still needs to address the right request.

## Retest before release

1. Repeat the Tokyo to Osaka change and swap two dated plans. Confirm the issues appear where I download. Confirm the corrected export has the right hotel and dated activities.
2. Record a bank request, complete it and import the schedule request. Confirm that each has its own cutoff and reply, and that removing a booking keeps a truthful history.
3. Enter Japanese place names. Confirm that the file preserves the spelling and that a failed export cannot appear saved.
4. Shorten a two-hotel trip, switch tabs after a destructive edit and mistap outside the mobile form. Confirm there is no false night to cover and no silent loss.
5. Invite a traveler with no trip data. Confirm that both people understand what the shared status means and that the organizer sees no private details.

## Scope and limits

This was a hands-on review of the local product, using fictional people, trips, uploads and messages. It included independent guest journeys, two signed-in accounts, live AI review, the landing demo, both in-app samples, manual entry, checklists, PDF and image upload, a schedule correction, invitation, recovery, saved submissions and follow-up. I inspected the downloaded schedule PDFs, editable Word text, private checklist and response text. I verified that the private archive downloaded. I deleted both test accounts through the app.

The mobile run used a browser viewport. I did not verify physical touch redaction, a printer, real document retention over 30 days, every device, other visa routes, live authority requirements or real filing. No one was contacted. Legal accuracy and security were outside the scope of this review. No app code was read or changed for this review.
