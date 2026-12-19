# Traveler scenarios tested on 19 December 2026

I used public traveler accounts to design tests, with synthetic names, dates, properties and documents. No real applications were uploaded or submitted. The examples are qualitative reports. They cannot establish approval odds or a universal filing rule. The source for checklist branches is the [New Delhi VFS tourism checklist](https://www.vfsglobal.com/one-pager/japan/india/delhi/pdf/Tourism-Visa.pdf). The itinerary fields follow the [Japanese embassy’s Schedule of Stay](https://www.in.emb-japan.go.jp/PDF/schedule_of_stay.pdf).

## Before booking

- A [first-time applicant](https://www.reddit.com/r/visas/comments/1wpxh2w/japan_visa_folks_help_a_confused_firsttimer_out/) asked about itinerary format and the date at the top of the form. The exported header is left blank for the applicant to confirm with their filing office. Open **Build my checklist** as a guest without supplying a flight. Complete a task, switch to Documents and return. The task remains checked. Guest work lasts until reload unless saved to an account.
- The [student without an income tax return](https://www.reddit.com/r/visas/comments/1xfwntj/japan_visa_for_a_post_graduate_medical_student/) and the [parent-funded Delhi applicant](https://www.reddit.com/r/visas/comments/1x1fh8f/japan_visa_for_students_sponsored_by_parent_vfs/) prompted separate checks for missing tax records, student paperwork and route eligibility. The first report is from another jurisdiction. Only the Delhi checklist drives the in-app document list. A sponsored traveler gets links to confirm the correct route.
- For [friends filing separately on one booking](https://www.reddit.com/r/visas/comments/1vvfs3q/japan_tourist_visa_common_hotel_bookings/) and [two applicants with different circumstances](https://www.reddit.com/r/visas/comments/1wk8zpe/japan_visa_approved_in_3_days_employed_vs/), test first and previous passports, independent checkmarks, duplicate names and distinct PDF filenames. A shared booking prompts a name check. Invitations share the trip title, relevant usernames and readiness status. Each account keeps its paperwork private. People managed inside one account are visible to that account.

## Preparing the schedule

- A [multi-city Japan itinerary](https://www.reddit.com/r/visas/comments/1wyviox/submitted_minimal_documents_japan_visa_received/) inspired the Tokyo, Kyoto and Hiroshima test. Enter 10–18 February, leave the 13th uncovered, then correct the second check-in. Check eight nights, including both transfers and an empty accommodation cell on departure. A separate test overlaps reservations and confirms that the app leaves both property and contact unassigned for the disputed night.
- [This itinerary question](https://www.reddit.com/r/visas/comments/1xp5or0/japan_visa_itinerary_help_for_vfs/) raised how much detail to add and where hotel contacts belong. Paste nine activities in the phone layout with one activity already present. Preview by date, keep the previous entry and download a reviewed PDF. Gateleaf cannot confirm whether the activities themselves are accurate.
- A [temporary reservation in Gurgaon](https://www.reddit.com/r/visas/comments/1vpq2w4/japan_tourist_visa_approved_vfs_gurgaon_timeline/) informed a hold-expiry test. Separately test a Bangkok connection without an onward flight, a next-day indicator at New Year, an ambiguous numeric date, and the difference between departing Japan and reaching India. Confirm incomplete dates manually. Gateleaf cannot check whether a reservation is still live.
- Upload two synthetic, out-of-order hotel PDFs plus journey notes. Confirm the two properties separately, reload, remove the first voucher and reload again. Confirmed hotel facts change while independent schedule entries stay intact. Use separate files for separate hotels. A combined voucher can require manual entry.

## After filing

A [family of five discovered the wrong departure after submission](https://www.reddit.com/r/visas/comments/1xoa1wu/japan_visa_accidentally_mentioned_departure_on/). The final row was blank. Reproduce the earlier filled departure, compare it with the booked date and inspect the changed fields. Save two different applicants’ replies, switch between them, and verify their completion marks independently. Change the working paperwork and confirm the outdated reply cannot be downloaded without review. Each recorded submission can have its own request, deadline and reply. A later request should preserve the earlier completion in history. Repeat with a partial import that contains only the deadline. Confirmation must wait for the new wording.

The filing record is the traveler's own account of what they submitted. Gateleaf never sends the response, contacts an authority or predicts a decision.

## Reproduction

Run `npm run check` for the local suite and `npm run test:live` for the browser journeys with the selected model. The live runs use fabricated data and incur provider usage. [The setup guide](../README.md) also lists the direct SDK tests. See [all browser scenarios](../tests/e2e), [stay checks](../tests/stays.test.ts), [applicant tests](../tests/applicant.test.ts), [filing comparisons](../tests/filing.test.ts) and [evidence validation](../tests/ingestion.test.ts).

## Results from this run

- Lint, type checks and the production build passed. All 122 automated checks and 15 Chromium scenarios passed. The responsive checks used 320, 390 and 1400 CSS pixels.
- Both production browser journeys passed against Amazon Bedrock. Four direct SDK cases and seven extraction edge cases also passed. These successes apply to the synthetic examples above. Model output can vary between runs.
- The direct Anthropic adapter was tested with a mock. No live Anthropic key, physical device, government portal, live reservation or real applicant record was used.
