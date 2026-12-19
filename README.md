# Gateleaf

A local-first pilot for preparing **Japan travel paperwork**. Start with a redacted travel confirmation, a hotel voucher and itinerary notes. Gateleaf extracts dates and evidence, checks them against each other, builds a Schedule of Stay and preserves each traveler’s declared filing. The traveler reviews, signs, prints and submits documents independently.

Before continuing development, read the [documentation index](docs/README.md), [product contract](docs/product-contract.md) and [decision ledger](docs/decisions.md). The user has requested a prompt-first way to start planning Japan without bookings or uploads. That requirement is accepted but **not implemented**; the current notes field extracts existing facts and does not generate a trip. The [current UX audit](docs/ux-audit-2026-12-19.md) records the resulting gaps.

## Start locally

Use Node 22.23.x, npm and a persistent disk. In the shell where you will start the app, load your temporary AWS environment script from its existing location outside this repository. The default provider is AWS Bedrock in us-east-1.

```sh
npm ci
npm run build
npm run start:managed
```

Open [Gateleaf on port 3026](http://127.0.0.1:3026). For development use `npm run dev`. These commands bind to loopback. Use one Next process per checkout. Keep credentials, original documents and application data outside the repository.

The managed command restarts a failed child and probes local storage. Use `npm start` for one unsupervised server. See [pilot operations](docs/operations.md) for backup, restore, deployment, isolation, account recovery and optional aggregate metrics.

## Pick up where you left off

The next action above the existing tabs takes you to a missing detail or conflicting row. Changes to a booking show the affected dates, printouts and filings before confirmation. Undo a correction before making another edit. In Travelers, open each person’s print list. Editing a schedule flags an affected reply for review. Submitted copies and dated completion records stay intact.

Signed-in schedule and reply drafts save automatically. Wait for **Draft saved** before you leave. Returning in the same tab restores your section. An unfinished saved field can also reopen in a fresh session. Confirmed trip data has a visible deletion date. Choose **Keep longer** to extend storage through a later date. In **My trips**, download a private JSON backup, restore it as a new trip or delete a record. Keep backups private as they contain readable excerpts. Request a recovery code during sign-up or use **Account → Get recovery code** while you still know your password. Store that code separately.

Use **Hide private details** to mask detected identifiers in notes, or **Redact** to cover regions of an image locally. Review the edited copy before sending it. PDF redaction needs a prepared copy, screenshot or pasted text. If the provider becomes unavailable, switch to manual entry and come back to Documents in the same tab. Unconfirmed notes and files never survive a page reload.

## Start without bookings

Choose **Build my checklist** to see the individual requirements before entering dates. Use **Enter manually** for a guest itinerary. Guests should save their trip to an account before refreshing. Each traveler has separate answers, tasks and checklist downloads. For a trip with several stops, enter each stay separately or upload one voucher per stay. Gateleaf shows missing nights and overlaps. In Schedule, **Paste daily plans** previews one activity per date and keeps existing activities by default.

See the [traveler scenarios and source discussions](docs/traveler-tests.md) and the [29 regression checks](docs/traveler-audit.md) for the cases behind these flows.

## Try the complete workflow

1. Choose **Load sample files** on the intake page. The fictional files are [a two-page itinerary](public/samples/itinerary.pdf) and [a hotel voucher](public/samples/stay.png). The example also fills a draft itinerary with a one-day discrepancy. Loading the files does not call the model.
2. Choose **Sign in to review**, create a test account with an alias and a password of at least ten characters, and select **Review with AI**. This sends three requests to your configured provider. Each file is read separately. The synthetic example is unsuitable for submission.
3. Inspect the original excerpts, page numbers, local dates and activity rows. If two sources disagree about the same field, choose one or edit it. Confirm only after checking the originals.
4. In **Checks**, review the departure discrepancy. The ticket leaves Japan on 14 January 2027. The draft says the 13th. For this fictional example enter “Visit the museum” on the 13th and “Depart Japan from Tokyo” on the 14th. Apply the correction.
5. In **Schedule**, inspect every row, confirm the review and download an A4 PDF or editable DOCX. The header date is left blank for you to confirm with your filing office. Unfinished schedules are marked as drafts. The app remembers the last reviewed PDF rows so it can identify changed pages later.
6. In **Travelers**, set the checklist scope, indicate any previous passports, prepare offline items and download a private report. People you add here are managed in the same account. Use an invitation for another adult’s independent account.
7. In **Filing**, record the version actually submitted and any handwritten changes. Edit the working schedule afterward to see the earlier copy preserved. For a synthetic follow-up, paste “Visa application centre. Please submit a revised Schedule of Stay by 5 January 2027.” into Documents. Review the request, check the deadline, edit the response and download the text. No external message is sent.
8. To remove the example, open **My trips** and delete its record. Use the account menu to erase an entire account.

**Explore an example** is a separate, pre-filled offline walkthrough. **Enter manually** needs no account or provider and keeps guest changes in the current tab only until saved.

## Change the AI provider

See [.env.example](.env.example). Credentials are read on the server. The default AWS SDK credential chain reads the temporary environment. Refresh expired AWS credentials outside Gateleaf. Restart the process if the environment changes.

| Setting | Bedrock | Anthropic direct |
| --- | --- | --- |
| AI_PROVIDER | bedrock | anthropic |
| Credential | AWS SDK credential chain | ANTHROPIC_API_KEY |
| Model override | BEDROCK_MODEL_ID | ANTHROPIC_MODEL_ID |
| Current default | us.anthropic.claude-haiku-4-5-20251001-v1:0 | claude-haiku-4-5-20251001 |

To use your own Claude key, set `AI_PROVIDER=anthropic` and `ANTHROPIC_API_KEY` in the server environment or ignored `.env.local`, then restart. Choose an available model supporting images and forced structured tool use. No UI or database migration is required. There is no automatic fallback between providers. The direct CLI verification script reads shell environment variables. Next also reads its local env files.

## Testing

The [extended suite](docs/extended-evaluation.md) adds 300 verifier cases and 100 simulated browser journeys. The [evaluation guide](docs/evaluation.md) covers the 88-case benchmark, two repair rounds and a separate eight-case audit. Run `npm run eval` locally for the 56 offline cases, or `npm run ralph -- --live` to start a paid repair loop with your configured model.

```sh
npx playwright install chromium
npm run check
```

This runs ESLint, type checking, unit tests, a production build and Playwright on a separate local port and temporary data directory. The normal browser suite uses a deterministic response fixture for the success path. Its negative upload tests stop before model inference. The automated sessions use only synthetic data. Never supply real travel records to the tests.

To exercise a **real provider** with the same settings as the server, explicitly run these after a successful build. The live runs incur provider usage charges.

```sh
npm run verify:ai
npm run verify:ingestion
npm run test:live
```

The first two test the SDK directly, including ambiguous dates, overnight travel, transfers and holds. The browser tests use the built app and the real model to check downloads, filing, reload, follow-up, multiple hotels, voucher removal and test account deletion. The mocked direct Anthropic SDK test in [tests/ai.test.ts](tests/ai.test.ts) is independent of live AWS execution.

## Boundaries and operations

* **Scope.** Up to 30 stays on one Japan itinerary. The personalized checklist covers self-funded adults with ordinary Indian passports applying for tourism under New Delhi jurisdiction without a guarantor. Each submission can have its own follow-up, deadline, cutoff time and response. Choose **New request** to preserve an earlier exchange in history, or **Update existing request** to correct it. The checklist uses the [VFS Delhi tourism checklist](https://www.vfsglobal.com/one-pager/japan/india/delhi/pdf/Tourism-Visa.pdf) and the [Japanese embassy’s Schedule of Stay](https://www.in.emb-japan.go.jp/PDF/schedule_of_stay.pdf). Recheck the [official instructions](https://www.in.emb-japan.go.jp/itpr_en/Visa.html) before use. Guidance is reviewed in code, with its date in [rules.ts](src/lib/rules.ts). It does not live-monitor policy updates. Insurance dates are an optional comparison. There is no visa decision, full application form, carrier monitoring, filing service, payment or booking integration.
* **Evidence.** The AI only proposes fields and source excerpts. Manual corrections and confirmation precede persistence. The reader checks excerpts against pasted text or the cited PDF page’s text layer when available. Images and scanned pages require visual review against the originals. The server processes uploads in memory and persists selected facts, extracted entries, file names, excerpts, checklists and revisions. Removing a source leaves independent draft rows and filing records in place. Delete the trip to clear those too.
* **Formats.** English-language input, up to six files at once. A PDF may have 1–12 pages up to 4 MiB. JPG and PNG accept up to 3.5 MiB each. Notes accept 16,000 characters. Automatic schedule filling spans up to 90 days. A4 PDFs support Latin text and Japanese place names. For Japanese, the app embeds [Zen Kaku Gothic New](https://github.com/google/fonts/tree/main/ofl/zenkakugothicnew) from the local font assets under the [SIL Open Font License](public/fonts/ZenKakuGothicNew-OFL.txt). Use DOCX for characters outside the bundled fonts.
* **Privacy.** Use fictional or carefully redacted records. Remove names, IDs, passport numbers, financial records and reservation codes before AI review. Automated detection is partial, especially on scanned images. The chosen provider processes the submitted content and has its own data policies. Gateleaf stores no raw uploads. Support does not require a copy of any original.
* **Local data.** Encrypted trip and username data live in SQLite under `~/.gateleaf` or `GATELEAF_DATA_DIR`. By default a private local key file sits beside the database. For a managed deployment supply a separate stable 32-byte base64 `GATELEAF_ENCRYPTION_KEY` before first use. Preserve the key with any backup. An unavailable key makes existing records unreadable. Trip records expire 30 days after the last successful trip save or on the later date chosen with **Keep longer**. Workspace access and supervised readiness checks purge expired records. Sessions last seven days. Password recovery requires a previously saved one-use code. There is no recovery by email.
* **Sharing.** One-use invitation links last 24 hours. Anyone with the unused link can accept it, so send it privately. A new link replaces the previous pending link. A companion receives a blank personal copy with the shared title. Only usernames, organizer role and explicitly shared completion status cross accounts. Deleting the organizer’s trip detaches independent copies.
* **Deployment.** Vercel uses durable private Postgres through the restricted `gateleaf_app` role, a separately managed encryption key, and shared database limits across function instances. Local development keeps encrypted SQLite on the current machine. Each incoming PDF or image is decoded in a disposable process. See the [operations guide](docs/operations.md) for production configuration, release verification and backup procedures, and the [traveler pilot protocol](docs/pilot.md) for acceptance checks.

## Code map

* [Document reader](src/lib/ai/index.ts) and [validation](src/lib/ai/schema.ts)
* [Source merging](src/lib/trip.ts), [checks](src/lib/rules.ts), [PDF and DOCX generation](src/lib/export.ts)
* [Workspace API](src/lib/store.ts), [authority checks](src/lib/server/auth.ts) and [trip revisions](src/lib/server/trips.ts)
* [Web application](src/components/Gateleaf.tsx) and [browser scenarios](tests/e2e)
