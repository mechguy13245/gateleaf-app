# Gateleaf

A pilot for **Japan trip planning and travel paperwork**. Start in Plan with an idea, without an account, bookings or uploads. Refine a provisional outline, then add known dates when ready. Documents separately extracts facts from redacted confirmations and notes; Gateleaf checks those facts, helps build a Schedule of Stay and preserves each traveler's declared filing. The traveler reviews, signs, prints and submits independently.

Before continuing development, read the [documentation index](docs/README.md), [product contract](docs/product-contract.md) and [decision ledger](docs/decisions.md). The prompt-first and 13-issue fixes passed local acceptance on 19 December and are running at localhost:3026; hosted publication remains a separate scheduled step. The [original UX audit](docs/ux-audit-2026-12-19.md) preserves the failure and [acceptance report](docs/ux-fixes-2026-12-19.md) records the tested build/results. Source implementation does not mean production has deployed.

## Start locally

Use Node 22.23.x, npm and a persistent disk. In the shell where you will start the app, load your temporary AWS environment script from its existing location outside this repository. The default provider is Amazon Bedrock in us-east-1.

```sh
npm ci
npm run build
npm run start:managed
```

Open [Gateleaf on port 3026](http://127.0.0.1:3026). For development use `npm run dev`. These commands bind to loopback. Use one Next process per checkout. Keep credentials, original documents and application data outside the repository.

The managed command restarts a failed child and probes local storage. Use `npm start` for one unsupervised server. See [pilot operations](docs/operations.md) for backup, restore, deployment, isolation, account recovery and optional aggregate metrics.

## Pick up where you left off

The next action follows the selected Schedule task; live filing requests are labeled as trip-wide reminders. Use Jump to day or First incomplete day to reach editing work. Changes to a booking show the affected dates, printouts and filings before confirmation. Undo a correction before making another edit. In Travelers, open each person's print list. Editing a schedule flags an affected reply for review. Submitted copies and dated completion records stay intact.

Signed-in planning, notes, schedule and reply drafts save to the encrypted private workspace. Wait for **Draft saved** before you leave. Returning in the same tab restores your section; a saved plan remains part of its private trip. A saved trip shows when it will be deleted and why, for example "Kept until 13 May 2027 (30 days after your trip)". A trip with dates is kept until 30 days after it ends, and never less than 30 days after the last save. A trip without dates is kept 90 days after the last save. From a week before deletion, the open trip and **My trips** warn you, and **Keep longer** is one tap away. In **My trips**, choose **Download a backup** for a private JSON copy, **Restore from a backup** to add it as a new trip, or delete a record. Keep backups private as they contain readable excerpts. Sign-up starts with **Continue with Google** when it is enabled, or with a username and password. For local username accounts, request a recovery code during sign-up or use **Account → Get recovery code** while you still know your password. Store that code separately; Google recovery stays with Google. Where popups are blocked, including Instagram and WhatsApp in-app browsers, Google sign-in opens in the same tab and brings your plan and notes back afterwards.

Planning drafts and unconfirmed notes that pass the privacy check can recover in the same tab for up to 24 hours after the latest recovery write. This browser-local recovery copy is limited: it excludes raw files, confirmed facts and source excerpts, is not server-encrypted, and can be lost when the tab closes, browser storage is cleared or storage is unavailable. It is not a full guest-trip backup. Save to an account for durable/cross-device access. Uploads must be selected again after reload.

Use **Hide private details** to mask detected identifiers in notes, or **Redact** to cover regions of an image locally. Review the edited copy before sending it. PDF redaction needs a prepared copy, screenshot or pasted text. When the detector flags sensitive draft text, the app blocks its cache/save/send path and keeps it only in the current page for correction. Detection is partial; keep private records out of planning. Provider failures retain the current task and input with retry/manual-entry options.

## Start without bookings

1. Enter a request such as “Help me plan a journey to Japan” in **Plan**. No account or upload is required. The configured provider returns a provisional outline with assumptions and at most two follow-up questions. Unknown dates are allowed; an unknown duration uses a disclosed seven-day starting assumption, with a maximum 21-day outline.
2. Supply preferences or edit a suggested day. The plan shows its title and days first. The summary, assumptions and follow-up questions are under **Details**. An overnight route, rough per-person day estimates in US dollars (excluding flights and hotels), transport advice and tips appear when the outline includes them. Refinement includes the current visible outline so a request about “day 3” uses that version. The request box keeps your own words. **Download PDF** saves a designed provisional plan; **Share** sends that PDF through a phone’s share sheet (WhatsApp appears there) or, once signed in, creates a read-only link to send on WhatsApp or copy. Or keep planning without dates.
3. When ready, supply a proposed arrival and explicitly choose **Use these ideas in my schedule**. This creates unreviewed rows with one concise line per day built from that day's ideas (for example “Tokyo — Asakusa, Senso-ji Temple”), plus manual draft dates. Accommodation and contact stay blank unless a confirmed stay already covers that night. It neither changes confirmed bookings nor overwrites an existing schedule; the full ideas stay in Plan.

Use **I already have bookings** on the Plan home, or the **Documents** tab, when you have factual travel details. The paperwork checklist is in **Travelers**; it is not required to start planning. **Enter manually** in Documents accepts known details and offers Plan without dates when you have none. Each traveler has separate answers, tasks and checklist downloads. For several stops, paste or upload your bookings: a note or file listing several hotels proposes one stay per property, each with its own dates and excerpt to check, and leaves any date it cannot place for you. You can also enter each stay yourself. A mixed upload keeps valid files and identifies each rejected file with a remedy. In Schedule, **Paste daily plans** previews one activity per date and keeps existing activities by default.

See the [traveler scenarios and source discussions](docs/traveler-tests.md) and the [29 regression checks](docs/traveler-audit.md) for the cases behind these flows.

## Try document review and paperwork

1. Choose **I already have bookings**, or open **Documents**, and choose **Load sample files**. The fictional files are [a two-page itinerary](public/samples/itinerary.pdf) and [a hotel voucher](public/samples/stay.png). The example also fills a draft itinerary with a one-day discrepancy. Loading the files does not call the model.
2. Choose **Sign in to review** and sign in with an authorized test identity or local alias account. After sign-in, the input remains available with an explicit **Continue review** action; check the notes/file list before sending it. Sign-in alone does not call the AI reader. Each file is read separately. The synthetic example is unsuitable for submission.
3. Inspect the original excerpts, page numbers, local dates and activity rows. If two sources disagree about the same field, choose one or edit it. Confirm only after checking the originals.
4. In **Checks**, review the departure discrepancy. The ticket leaves Japan on 14 January 2027. The draft says the 13th. For this fictional example enter “Visit the museum” on the 13th and “Depart Japan from Tokyo” on the 14th. Apply the correction.
5. In **Schedule** (the **Japan visa itinerary (Schedule of Stay)**), optionally choose **Make it embassy-ready**. It previews definite one- or two-line activities from the configured provider, checked against each day's own text, and hotels and contacts copied from confirmed stays, never from AI; accept or reject each change. Then inspect every row, confirm the review and download an A4 PDF or editable DOCX in the four official columns, named like `Gateleaf-Japan-visa-itinerary-3-to-13-Apr-2027-<revision>.pdf`. A hotel repeated on consecutive nights prints as “Same as above”. The header date is left blank for you to confirm with your filing office. Unfinished or unreviewed schedules are marked DRAFT at the top and in the footer. The app remembers the last reviewed PDF rows so it can identify changed pages later.
6. In **Travelers**, choose the state or union territory each person lives in, then answer five yes/no questions (ordinary passport, adult, holiday, paying for themselves, no guarantor). Residents of the Embassy of Japan’s New Delhi area get the VFS New Delhi checklist; anyone else is shown their own consulate and VFS centre with official links. Then indicate any previous passports, prepare offline items and download the traveler's private checklist PDF (`Gateleaf-checklist-<alias>.pdf`), grouped into what to print and bring, what to carry on the day and what to confirm first, with each item's official source. People you add here are managed in the same account. Use an invitation for another adult’s independent account.
7. In **After VFS**, record the version actually submitted and any handwritten changes. Until something is recorded the tab stays hidden; open it from Travelers (**Applied? Record what you submitted**) or from the schedule's export panel (**Record what you submitted**). Edit the working schedule afterward to see the earlier copy preserved. For a synthetic follow-up, paste “Visa application centre. Please submit a revised Schedule of Stay by 5 January 2027.” into Documents. Review the request, check the deadline, edit the response and download the text. No external message is sent.
8. To remove the example, open **My trips** and delete its record. Use the account menu to erase an entire account.

**My trips → Explore example trip** opens a separate, pre-filled offline walkthrough. Its save feedback says Fictional example only. **Enter manually** needs no account or provider; guest facts and schedule changes remain in the current tab until saved to an account. Planning/note recovery does not back up that full guest itinerary.

## Change the AI provider

See [.env.example](.env.example). Credentials are read on the server. The default AWS SDK credential chain reads the temporary environment. Refresh expired AWS credentials outside Gateleaf. Restart the process if the environment changes.

| Setting | Bedrock | Anthropic direct |
| --- | --- | --- |
| AI_PROVIDER | bedrock | anthropic |
| Credential | AWS SDK credential chain | ANTHROPIC_API_KEY |
| Model override | BEDROCK_MODEL_ID | ANTHROPIC_MODEL_ID |
| Current default | us.anthropic.claude-haiku-4-5-20251001-v1:0 | claude-haiku-4-5-20251001 |
| Trip plan model | BEDROCK_PLANNING_MODEL_ID, default us.anthropic.claude-sonnet-4-6 | ANTHROPIC_PLANNING_MODEL_ID, default the model above |

To use your own Claude key, set `AI_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` in the server environment or ignored `.env.local`, then restart. Choose an available model supporting images and forced structured tool use. No UI or database migration is required. There is no automatic fallback between providers. The direct CLI verification script reads shell environment variables. Next also reads its local env files.

## Testing

The [extended suite](docs/extended-evaluation.md) adds 300 verifier cases and 100 simulated browser journeys. The [evaluation guide](docs/evaluation.md) covers the 88-case benchmark, two repair rounds and a separate eight-case audit. Run `npm run eval` locally for the 56 offline cases, or `npm run ralph -- --live` to start a paid repair loop with your configured model.

```sh
npx playwright install chromium
npm run check
```

This runs ESLint, type checking, unit tests, a production build and Playwright on a separate local port and temporary data directory. Deterministic reader/planner fixtures verify their labeled cases; they do not establish arbitrary live-provider behavior. New focused cases cover [planning](tests/e2e/planning.spec.ts), [plan sharing](tests/e2e/plan-share.spec.ts), [intake recovery](tests/e2e/intake-recovery.spec.ts), [mobile controls](tests/e2e/mobile-workspace.spec.ts) and [draft privacy/recovery](tests/planning-draft.test.ts). The automated sessions use synthetic data. Never supply real travel records to the tests, and do not rebuild a checkout while it serves another user's session.

The [product acceptance gate](docs/product-contract.md#ux-acceptance-gate) additionally requires uncoached starting goals, the exact failed prompt through the configured provider, uncertainty/refinement, error recovery and the actual served revision. Record outcomes in the [current acceptance report](docs/ux-fixes-2026-12-19.md); a fixture count or HTTP 200 alone is insufficient.

To exercise a **real provider** with the same settings as the server, explicitly run these after a successful build. The live runs incur provider usage charges.

```sh
npm run verify:ai
npm run verify:ingestion
npm run test:live
```

The first two test the SDK directly, including ambiguous dates, overnight travel, transfers and holds. The browser tests use the built app and the real model to check downloads, filing, reload, follow-up, multiple hotels, voucher removal and test account deletion. The mocked direct Anthropic SDK test in [tests/ai.test.ts](tests/ai.test.ts) is independent of live AWS execution.

## Boundaries and operations

* **Scope.** Up to 30 stays on one Japan itinerary. The personalized checklist covers self-funded adults with ordinary Indian passports applying for tourism without a guarantor who live in the Embassy of Japan’s New Delhi area. Gateleaf asks for the state or union territory and routes everyone else to the Consulate-General in Mumbai, Chennai, Bengaluru or Kolkata; the mapping, its official sources and check date are in [jurisdiction.ts](src/lib/jurisdiction.ts). Each submission can have its own follow-up, deadline, cutoff time and response. Choose **New request** to preserve an earlier exchange in history, or **Update existing request** to correct it. The checklist uses the [VFS Delhi tourism checklist](https://www.vfsglobal.com/one-pager/japan/india/delhi/pdf/Tourism-Visa.pdf) and the [Japanese embassy’s Schedule of Stay](https://www.in.emb-japan.go.jp/PDF/schedule_of_stay.pdf). Recheck the [official instructions](https://www.in.emb-japan.go.jp/itpr_en/Visa.html) before use. Guidance is reviewed in code, with its date in [rules.ts](src/lib/rules.ts). It does not live-monitor policy updates. Insurance dates are an optional comparison. There is no visa decision, full application form, carrier monitoring, filing service or travel booking integration. Gateleaf bills for its own subscriptions and AI credits. See [AI credit use](docs/payments.md#ai-credit-use).
* **Planning and evidence.** Planning produces suggestions with assumptions, not verified prices, availability, reservations or filing facts. The evidence reader separately proposes fields and source excerpts; manual review/confirmation precedes their adoption as confirmed facts. Pending plans/notes can save as explicitly unfinished drafts. The reader checks excerpts against pasted text or the cited PDF page's text layer when available. Images and scans require visual review against originals. Raw uploads are processed in memory; selected facts, extracted entries, filenames, excerpts, checklists and revisions can persist. Removing a source leaves independent draft rows and filing records in place. Delete the trip to clear those too.
* **Formats.** English-language input, up to six files at once. A PDF may have 1–12 pages up to 4 MiB. JPG and PNG accept up to 3.5 MiB each. Notes accept 16,000 characters. Automatic schedule filling spans up to 90 days. A4 PDFs support Latin text and Japanese place names. For Japanese, the app embeds [Zen Kaku Gothic New](https://github.com/google/fonts/tree/main/ofl/zenkakugothicnew) from the local font assets under the [SIL Open Font License](public/fonts/ZenKakuGothicNew-OFL.txt). Use DOCX for characters outside the bundled fonts. The plan PDF embeds static Newsreader and DM Sans instances and a small symbols subset, all OFL, from [public/fonts/plan](public/fonts/plan); [scripts/plan-fonts.py](scripts/plan-fonts.py) regenerates them. Characters outside those fonts, such as emoji, are left out of the plan PDF with a notice.
* **Privacy.** Use fictional or carefully redacted records. Remove names, IDs, passport numbers, financial records and reservation codes before AI review. **Make it embassy-ready** sends only each day's activity text; detected identifiers block that request before it leaves the browser. Automated detection is partial, especially on scanned images. The chosen provider processes the submitted content and has its own data policies. Gateleaf stores no raw uploads. Support does not require a copy of any original.
* **Local data.** Encrypted trip and username data live in SQLite under `~/.gateleaf` or `GATELEAF_DATA_DIR`. By default a private local key file sits beside the database. For a managed deployment supply a separate stable 32-byte base64 `GATELEAF_ENCRYPTION_KEY` before first use. Preserve the key with any backup. An unavailable key makes existing records unreadable. Each successful save recomputes when a trip is deleted. A trip with dates is kept until 30 days after its latest travel date (departure, return, stays, schedule days or draft dates), and never less than 30 days after the save. A trip without dates is kept 90 days after the save. A date chosen with **Keep longer** is never shortened. Trips saved under the earlier 30-day rule move to the date their last save now earns. Workspace access and supervised readiness checks purge expired records. Sessions last seven days. Password recovery requires a previously saved one-use code. There is no recovery by email.
* **Sharing.** One-use invitation links last 24 hours. Anyone with the unused link can see who sent it and accept it, so send it privately. A new link replaces the previous pending link. A companion gets their own private trip. While the organizer shares, the companion also sees a read-only view of the organizer's plan, flight dates, stays and Schedule of Stay days, and can copy them into their own trip with **Copy into my trip**. Nothing else crosses accounts besides usernames, the organizer role and explicitly shared completion status: no documents, excerpts, checklists, filings, notes or planning answers. Booking references and identity numbers in shared fields are masked. The organizer can stop sharing at any time. Groups formed before this release start unshared until their organizer turns sharing on. A companion can leave and keep their copy. Deleting the organizer's trip detaches independent copies and ends sharing.
* **Shared plans.** A plan PDF, share-sheet message or link contains only the provisional outline: title, days, overnight bases, rough per-person dollar estimates (excluding international flights and hotels), transport advice and tips. It never includes the request, brief answers, summary, assumptions, questions, documents, people or account details, and every string passes the draft privacy detector first. Only a signed-in owner of a saved trip can create a link; guests can download or share the PDF. A link is read-only, `noindex`, and lasts 30 days or until the trip’s own deletion date if sooner. The owner can update it after edits or stop it in **Plan → Share** or on the shared page. Deleting the trip or account removes it. See [GL-051–GL-053](docs/decisions.md#19-december-2026-icp-user-test-amendments).
* **Deployment.** Vercel uses durable private Postgres through the restricted `gateleaf_app` role, a separately managed encryption key, and shared database limits across function instances. Local development keeps encrypted SQLite on the current machine. Each incoming PDF or image is decoded in a disposable process. See the [operations guide](docs/operations.md) for production configuration, release verification and backup procedures, and the [traveler pilot protocol](docs/pilot.md) for acceptance checks.

## Code map

* [Document reader](src/lib/ai/index.ts) and [validation](src/lib/ai/schema.ts)
* [Planning provider](src/lib/ai/planning.ts), [planning schema](src/lib/planning.ts) and [explicit schedule conversion](src/lib/planning-draft.ts)
* [Shared outline](src/lib/plan-share.ts), [plan PDF](src/lib/plan-pdf.ts), [share links](src/lib/server/shares.ts) with their [API](src/app/api/share/route.ts), [public plan page](src/app/p/[token]/page.tsx) and [share controls](src/components/PlanShare.tsx)
* [Embassy-ready rewrite provider](src/lib/ai/itinerary.ts), [route](src/app/api/itinerary/route.ts), [concise lines and grounding checks](src/lib/itinerary-text.ts), [stay fills and preview](src/lib/itinerary.ts) and [itinerary/checklist layout](src/lib/packet/layout.ts)
* [Tab draft recovery](src/lib/draft-recovery.ts), [draft privacy](src/lib/draft-privacy.ts) and [intake recovery](src/lib/intake-recovery.ts)
* [Source merging](src/lib/trip.ts), [checks](src/lib/rules.ts), [PDF and DOCX generation](src/lib/export.ts)
* [Workspace API](src/lib/store.ts), [authority checks](src/lib/server/auth.ts) and [trip revisions](src/lib/server/trips.ts)
* [Filing-office routing](src/lib/jurisdiction.ts), [route questions](src/lib/eligibility.ts) and [the Travelers route step](src/components/FilingRoute.tsx)
* [Web application](src/components/Gateleaf.tsx), [app shell](src/components/Shell.tsx) and [browser scenarios](tests/e2e)
