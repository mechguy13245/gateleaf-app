# Extended traveler evaluations

Run these alongside the [original benchmark](evaluation.md). They have separate reports and denominators. All examples are synthetic. Never paste traveler records into a fixture or share private reports.

## Running the suites

Use Node 22, install the locked dependencies with `npm ci`, and run from the repository root.

| Command | Coverage |
| --- | --- |
| `npm run eval:extended` | 300 offline checks of the production verifier, including 60 checks of confirmed policy dates against a trip |
| `npm run eval:extended -- --live` | A fixed sample of 25 of those documents through the configured provider, including four PDFs and four PNGs |
| `npm run eval:extended -- --live-all` | All 300 original synthetic inputs through the configured provider |
| `npm run ralph -- --extended --confirm 2` | Two clean development passes on the same revision and a final reserved partition |
| `npm run eval:journeys` | 100 Chromium journeys against a production build, in an isolated local workspace |

Build with `npm run build` and install Chromium with `npx playwright install chromium` before browser tests. The 100 journeys run on port 3031 with two workers. The standard Playwright command excludes them. Avoid rebuilding during an active browser run.

Live commands incur charges. Source the provider credentials outside the checkout. The reader accepts the same Bedrock or direct Claude configuration as the app. Each live case submits one synthetic source through the normal reader with up to three cases in flight. Provider outages interrupt a run. Keep completed reports in the ignored `.eval-runs/` directory.

## Why these cases

Public accounts of [family applications with several stops](https://www.reddit.com/r/visas/comments/1wcj2sp/japan_tourist_visa_approved_in_2_working_days_for/), [rail travel alongside flights](https://www.reddit.com/r/visas/comments/1rjoh37/japan_visa/), [an itinerary printed during checkout](https://www.reddit.com/r/visas/comments/1xjgno9/to_everyone_applying_for_japan_visa_from_india/) and [a wrong departure in a filed schedule](https://www.reddit.com/r/visas/comments/1xoa1wu/japan_visa_accidentally_mentioned_departure_on/) informed the scenarios. These are illustrative experiences. Consult the [traveler research notes](traveler-tests.md) for additional examples and links to the official paperwork.

The [case generator](../scripts/extended/cases.ts) combines two independent choices in each family. These are constructed variations, so failures can cluster by cause. Counts describe coverage of these combinations.

| Family | Two dimensions | What can go wrong |
| --- | --- | --- |
| Flight | 10 inbound situations × 6 return legs | A layover, hold expiry, incomplete year or home arrival supplies an incorrect Japan date |
| Hotel | 10 calendar formats or date ambiguities × 6 contact situations | A voucher mixes the booking agent with the property, reverses date order or fills an unverified value |
| Request | 10 timing contexts × 6 requested items | A receipt or appointment creates a false deadline, or a legitimate paperwork request gets rejected |
| Schedule | 10 layouts × 6 reading errors | Row omissions, mistaken domestic transfers, wrong contacts or swapped activities change the schedule |
| Policy | 6 trip lengths and calendar boundaries × 10 coverage windows | A partial date, reversed range or one-day shortfall is reported as covering the trip |

The offline runner sends a synthetic reading and its separate source through the production input checks and evidence validator. The live runner sends only the source through the provider. Both apply the [same scored expectations](../scripts/extended/score.ts). Each case must meet every labeled expectation. The unsafe counter tracks specific wrong facts and false matches. It cannot establish overall safety. Policy comparisons only evaluate dates.

## Using the repair loop

The reports include the source fingerprint of the library and lockfile, the evaluator fingerprint, provider, model, per-case assertions and run time. The runner stops if code changes mid-run. Use a fresh path for each report. Compare only runs of the same suite, selected IDs and provider mode.

```sh
npm run eval:extended -- --out .eval-runs/extended-before.json
# After a product repair, use the earlier report and enter next when prompted.
npm run ralph -- --extended --regression .eval-runs/extended-before.json --confirm 2 --dir .eval-runs/extended-repair
npm run eval:report -- .eval-runs/extended-before.json .eval-runs/extended-repair/final.json
```

For a new campaign, omit `--regression`. The default split reserves 12 cases in each family for a final check, leaving 240 development cases. Adding `--live` to the extended Ralph command uses only the 25-document sample, split into 20 development cases and five reserved cases. Full live evaluation requires a separate `--live-all` run. Once any reserved example is inspected, treat it as a regression. The matrix shares patterns between its partitions and cannot estimate performance on previously unseen source formats.

## Browser coverage

Each journey starts with a new browser context. Viewports vary from 320 to 1440 CSS pixels. Four groups of 25 combine five starting situations with five subsequent actions.

- Checklist profiles change answers, revisit scope, switch travelers, reject duplicate aliases or download a private checklist.
- Stays cross calendar boundaries and exercise overlaps, gaps, reordered vouchers, replacement properties and contact changes. The first missing field must take focus after one click.
- Pasted plans test consent before replacing activities, cancellation, blank lines, extra dates and length limits. Returning to Schedule must preserve the saved values.
- Filing changes alter an activity, property, contact, airport or lodging cell. The tests check stale replies, earlier copies, deadline changes, completed status and applicant separation.

The [browser suite](../tests/e2e/extended-journeys.spec.ts) also checks page errors and horizontal overflow. Its timing annotations measure scripted interactions. Completion time and the share of real people who can finish unaided still require an observed traveler study.

## 19 December 2026 regression run

After calibrating the fixtures against adversarial readings, the first complete run on the fixed matrix passed 268 of 300. Four related problems produced the 32 failing cases. They involved an airport en route to Japan, a receipt issuer mistaken for a deadline, a third-party help desk quoted with a property address and domestic rail travel mistaken for border crossings. After repairs, two consecutive runs passed all 300 cases and all 2,166 assertions. Neither run needed credentials. The evaluator fingerprint started with `22fcf45e56a3`.

The 100-journey suite exposed a separate issue where a previously completed response still looked complete after editing a schedule. On the rebuilt app all 100 journeys passed. The first 25-document Bedrock run found a dropped draft departure beside a conflicting ticket date. The reader now recovers unique border crossings from explicit, fully dated table rows and keeps the ticket dates separate.

Two subsequent 25-document Bedrock runs passed 25 of 25 and all 180 assertions on each pass. The original 88-case regression also passed, including all 32 live reads. The other 275 new verifier cases have deterministic offline coverage only.

The separate eight-document Bedrock reserve caught a privacy false positive. A guest count on a voucher had been treated as a personal name. After restricting the exemption to complete occupancy counts, all eight passed. The [redaction regression tests](../tests/reader-safety.test.ts) include a count followed by a person’s name, which must still be hidden.
