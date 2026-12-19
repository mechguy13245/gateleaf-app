# ICP user test, 19 December 2026

**Status:** findings recorded. Fixes are being made under the user's instruction to fix every finding. The decisions are GL-031 onward in [the decision ledger](../decisions.md#19-december-2026-icp-user-test-amendments). A finding closes only after its original scenario is repeated on the served revision, per [the UX acceptance gate](../product-contract.md#ux-acceptance-gate). The coordinator's acceptance report will record each closure. This page keeps the findings as they were observed.

## How the test was run

**Persona:** the test was run as the ideal customer, "Ishita". She is 29, lives in Gurugram, is planning her first Japan trip with her partner for April cherry blossom, and files at VFS New Delhi. Her partner "Kabir" joined from an iPhone invite. All names, bookings and accounts were synthetic, and both test accounts were deleted afterwards.

**The research behind the persona:**
- Indian visitors to Japan rose from 176,000 in 2019 to 315,000 in 2025, and passed 361,000 by November 2026.
- 79–89% of Indian leisure visitors are on their first trip.
- Most travel as a couple or family and plan the trip themselves.
- A visa costs about ₹1,300 per person. Atlys charges ₹2,990 per person for visa help.

The full ICP and market notes are kept outside this repository with the test materials.

**Served build:**
- **App:** localhost 3026, served runtime `9e5a5b1` (build `qicMDye_5VlMq1MCL_Zeh`), source main `dc3f0e2`.
- **Landing page:** localhost 3003, a release built before the pricing commit `9d43c48`.
- **Production:** unchanged.

**Devices and conditions:**
- Desktop Chromium at 1440×900.
- WebKit iPhone 15 emulation.
- Slow 4G with a 4× CPU slowdown.
- Dark color scheme and reduced motion.

## Critical findings

| # | Finding | Evidence |
|---|---|---|
| 1 | Document upload failed for every file, including the app's own `public/samples/itinerary.pdf` and `stay.png`. Each failed with HTTP 422 and "This PDF/image could not be read". The message blamed the traveler's file, and nothing showed progress during a 60-second wait. Pasted text worked. **Root cause:** the served release folder symlinks `node_modules`, while the sandboxed decoder may read only the symlink path. | ![Upload failed](2026-12-19-icp-user-test/upload-failed.webp) |
| 2 | Pricing showed Starter $99, Business $499 and Enterprise $999 per month in USD to someone planning one holiday from India. | ![USD pricing](2026-12-19-icp-user-test/usd-pricing.webp) |
| 3 | 2 of 6 plan builds failed: one refinement with HTTP 502, and one fresh build that asked for a trip length the traveler had already chosen. Retrying worked. | |
| 4 | Plans got Japan wrong, and that text flowed into the visa itinerary. Examples: "Kanazawa to Hiroshima via Naoshima"; a summary day trip missing from the days; a ryokan "booked" and then asked about; Koffee Mameya placed in Shimokitazawa; Café Bibliotic Hello! on the Philosopher's Path; Kofuku-ji in Osaka. | |
| 5 | An invited partner got an empty workspace, with no plan, flights, hotels or schedule. | ![Partner workspace](2026-12-19-icp-user-test/partner-empty-workspace.webp) |
| 6 | Trips auto-deleted 30 days after the last save. A December plan for an April trip showed "Auto-deletes 18 Jan 2027". | ![Keep longer](2026-12-19-icp-user-test/keep-longer.webp) |

## High-priority findings

| # | Finding |
|---|---|
| 7 | Two hotels pasted with names and dates were left blank, with a message to "upload separate confirmations". |
| 8 | The Schedule of Stay PDF reads like a blog post: AI paragraphs with "or" alternatives, and 11 days over 3 pages. |
| 9 | The landing page sells paperwork while the app opens with planning. The landing page has no ₹ price, privacy policy or terms, and doesn't say who runs Gateleaf. |
| 10 | "3 to 13 april 2027" still produced "How much time do you have in Japan?". |
| 11 | Sign-up said "Welcome back" to new visitors and to invited partners. "Create account" was the last link, the Google button had no logo, and the recovery-code warning frightened people. |
| 12 | "Download plan" produced a `.txt` file that included the assumptions and questions. There was no share link or WhatsApp share. |
| 13 | Nothing asked which state the traveler lives in. Instead they had to tick a statement about "New Delhi jurisdiction". |

![Schedule PDF](2026-12-19-icp-user-test/schedule-pdf-blog.webp)

## UI, loader, mobile and speed findings

- **Loader:**
  - Smooth: 60 fps with 0 dropped frames, and no animation when reduced motion is on.
  - Its flat clip-art doesn't match the landing page's painted art, its rotating lines are tips rather than progress, and the plan pops in with no reveal.
  - The brief summary repeats raw text such as "3 to 13 april 2027".
- **Plan page:**
  - It opens scrolled past the title.
  - The summary and assumptions come before Day 1, which starts about 3.7 screens down on iPhone.
  - There's no route, no ₹ and no rail advice.
  - After a rework, the prompt box shows "My preferences / answers:", the header title goes stale, and the placeholder suggests "Seven days".
- **First screen:** five competing actions, an empty right side on desktop, and a look much plainer than the landing page.
- **Mobile:**
  - The header wraps and Help is hidden.
  - The trip title fills the first screen.
  - The tabs are cut off with no scroll hint.
  - "Edit day" wraps onto two lines.
- **Small issues:**
  - The orange "Checks 3" badge shows on brand-new trips.
  - The "Saved" toast covers content.
  - The "Redact" link is misaligned.
  - The checklist PDF looks like a printout, with "[x]" boxes and a `traveler-01` file name.
  - The provider is named "Amazon Bedrock" in one place and "AWS Bedrock" in another.
- **Speed:**
  - On slow 4G the app shows plain "Opening Gateleaf…" text first.
  - The 530 KB loader image downloads on the first screen.
- **Wording:**
  - The "Next step" banner talks about local time.
  - The correction dialog talks about "submitted copies".
  - My trips says "Backup (JSON)".
  - The Filing tab is jargon.
  - Help is dense text.

![First screen](2026-12-19-icp-user-test/first-screen.webp)

![iPhone loader](2026-12-19-icp-user-test/iphone-loader.webp) ![iPhone plan top](2026-12-19-icp-user-test/iphone-plan-top.webp)

## What worked

- **The checks.** They found 6 nights with no hotel and a 12 vs 13 April departure mismatch, and accounted for an overnight arrival. Each check showed the matching source text, and the correction preview is well designed.
- **The landing page:** fast, good-looking, with a clear interactive sample.
- **Planning questions:** they skipped what the prompt already said.
- **Exports:** the draft PDF and DOCX both worked.
- **The checklist:** it matches the VFS New Delhi list.
- **Account deletion:** it asked for the password, and a deleted account could not sign in again.

![Checks](2026-12-19-icp-user-test/checks-good.webp)

## Not tested

- A completed Google sign-in, because there was no test Google account. The Instagram and WhatsApp in-app browsers were not tested either.
- Android, screen readers, and a real VFS submission.
