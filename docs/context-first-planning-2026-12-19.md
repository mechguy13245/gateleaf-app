# Context-first Japan planning — 19 December 2026

**Local acceptance complete under GL-030.** The context-first runtime is now available on localhost 3026 with the user's existing data and configuration preserved. Production is unchanged and still requires the scheduled hosted acceptance.

The user rejected the static “Building your plan” wait and the generic first-week outline returned before Gateleaf knew their dates or companions. Decisions GL-026–GL-029 supersede the earlier outline-first choice in GL-017. The earlier tests established generation, refinement and recovery; they did not establish sufficient personalization before generation. That was a missing acceptance criterion. GL-030 closes the replacement's local acceptance without deleting that history.

## Source and release identity

- Runtime source: `9e5a5b1ac3aa9a0ac4ebdd6593580a401f06964b`.
- Production-mode build: `qicMDye_5VlMq1MCL_Zeh`.
- Acceptance checkout after test-assertion corrections: `94d1c5021a26d483024ae4a2caddfd40553cf16a`. The coordinator verified no runtime, package or configuration changes from the runtime source through this checkout. The final documentation commit and its exact-head CI are not asserted by this runtime report.
- Full live-provider walkthroughs: isolated guest workspace at `http://localhost:3033`, using the configured Amazon Bedrock provider and background T3 preview tabs.
- User-facing local runtime: the same immutable build switched to the existing supervisor at `http://localhost:3026` on 19 December 2026 at 14:49:30 UTC. Health checks succeeded through both localhost and 127.0.0.1. Existing private configuration was retained; the user's SQLite logical snapshots matched exactly before and after the switch.
- Post-switch UI check: a fresh background guest tab on localhost 3026 repeated the exact vague prompt, received POST `/api/plan` 200 and reached the timing question before any outline. Page, asset and workspace health checks returned 200; no console errors were recorded.
- Cleanup: the coordinator closed all four owned QA tabs and stopped the isolated 3033/3034 servers; the supervised localhost 3026 service remains healthy.
- Hosted publication remains in the existing 20 December 18:15 IST release / 20:15 IST recovery window. No paid upgrade, new schedule, shared Auth change or production deployment is part of this local change.

## Adopted experience

1. Read the supplied request as a brief. Missing timing, duration, companions and optional preferences remain empty; the extraction must quote supplied wording rather than invent seven days, solo travel or a departure city.
2. Ask only missing timing, duration and companions, one question at a time. Flexible dates and deliberately unsure answers are valid. Exact dates are not mandatory.
3. Show an editable brief and optional starting city, interests, budget and pace. Existing optional choices appear in a compact summary rather than a long open form. The traveler explicitly chooses **Build my Japan plan**.
4. Show animated travel artwork, phase-specific guidance that changes every five seconds, elapsed waiting time and a prominent Stop control. Scroll the loader into view. After 30 seconds explain the delay and recovery. These are waiting messages, not fabricated location detection, live search, percentages or completed backend steps. Reduced motion and restrained status announcements are supported.
5. Retain eligible context through reload, cancellation and retry using the existing tab/account boundaries. Reworking after refinement extracts only the new answers before merging them with reviewed choices; old original wording cannot overwrite a corrected companion choice.

A complete unambiguous ISO date range supplies inclusive arrival/departure days when no separate duration was stated. If extraction repeats that same date range as the duration, the UI converts it to the same inclusive day count. A stated different duration or an explicit unsure choice is retained. Date-span differences remain visible at review. The brief accepts a longer trip; a generated outline still covers at most 21 days, disclosed before generation. Suggestions do not become confirmed booking facts.

## Acceptance evidence

| Check | Result and scope |
| --- | --- |
| Full lint, TypeScript and production build | Passed. |
| Full unit suite | 280 passed; one existing hosted-only skip. |
| Focused planning/context/draft cases | 48 passed after integration corrections. |
| Evidence evaluations | 56 cases passed. |
| Extended evaluations | 300 cases / 2,166 checks passed. |
| Extended browser journeys | All 100 passed. |
| Full regular browser run | 77 passed; two test-assertion failures, detailed below. |
| Focused planning rerun after test-only corrections | All 18 passed, including both cases that failed in the full run. Across the full and focused runs, all 79 unique regular browser cases passed. This is not a single clean 79-case full run. |

The browser coverage includes vague prompts at 320/375/1280 widths, fully supplied context, unsure answers, exact-date duration, 30-day requests, companion correction, refinement/rework precedence, retries, sensitive context, reload, account changes, delayed responses, timed messages, reduced motion and cancellation. Automated coverage and the live walkthroughs below establish the local acceptance claim; they are not a human participant study or a new real Google sign-in roundtrip.

The live vague input was `Help me plan a journey to Japan.` Its brief response returned all seven context fields empty (HTTP 200, approximately 3.8 seconds). The UI asked missing timing, duration and companions before any itinerary request. No outline appeared before questions or final submission, and no uploads or sign-in were needed.

The selected brief was flexible timing; 10 days; family with two adults and one child; departure Delhi; food, parks and quiet neighborhoods with easy transfers; relaxed pace. After review and explicit **Build my Japan plan**, the live itinerary response returned ten numbered days (HTTP 200, approximately 8.3 seconds), retaining the family/interest context and flexible dates. These timings describe the observed requests, not a latency guarantee.

The detailed mobile input was `Plan Japan from 2027-04-01 to 2027-04-10 with my partner, starting from Delhi. We enjoy quiet gardens and food, with a relaxed pace.` It went directly to editable review without repeated core questions. The brief showed the supplied range, inclusive **10 days** and partner, while the prefilled optional summary remained collapsed. At a 375px viewport, document width was also 375px, with no horizontal overflow. This walkthrough accepted the brief/review behavior; it did not independently validate a generated itinerary for those dates.

After the local switch, the coordinator repeated `Help me plan a journey to Japan.` on localhost 3026 in a fresh background guest tab. The actual POST returned 200 and the UI showed **When are you thinking of going?**, with flexible/month/exact-date choices and no itinerary or upload requirement. This verifies the handoff to the user's local address. The full family and detailed-prompt walkthroughs above were performed on the identical runtime at localhost 3033.

The local evidence directory is `/tmp/gateleaf-context-acceptance`. Relevant records include `live-vague.json`, `live-detailed.json`, `localhost-final.json`, `switch.json`, `browser-final.log`, `planning-confirmed.log`, `focused-unit.log` and `extended-browser.log`. Earlier failed/interrupted logs remain there as provenance. These machine-local artifacts are not portable repository fixtures; this report records their sanitized outcomes without committing private configuration or database contents.

## Corrections found during acceptance

Independent review found and corrected stale companion descriptions when changing category, pressure to shorten a longer trip, redundant duration questions for complete dates, and old prompt wording replacing reviewed choices after refinement. The live walkthrough also moved the loader and Stop into view and compacted the populated preference review.

An initial browser run could not locate the custom duration field by its concise accessible name; the field now has a precise label and a separately described hint. Later selectors matched both the trip heading and result heading or assumed optional preferences were always open. Those assertions were scoped to the actual planner/result and summary controls.

The full regular run's two remaining failures were test assertions against correct runtime behavior. After successful refinement, the submitted answer clears, so **Update my plan** is correctly disabled until new text is entered; the assertion now checks that state and the available rework action. The unsure-answer assertion counted a hidden optional pace option as a third **Not sure yet** value; it now scopes to the reviewed core definition values. One interim focused rerun used the wrong rework-button label and was corrected in the test. All 18 planning cases then passed. These final corrections changed tests only; runtime privacy, outline and account checks were not weakened. The full run was not repeated after those test-only corrections, so its original 77-pass/two-failure result remains visible.

## Limits and hosted acceptance

The live model output remains a provisional suggestion. Transport times, route possibilities, attraction suitability, prices, opening times, reservations, weather and visa eligibility were not independently verified. There is no live travel-data integration or completed human participant study, and this acceptance did not perform a new real Google sign-in roundtrip. The configured provider was exercised without a fallback. A successful context flow does not make every suggested route or travel claim verified. Each outline still covers at most 21 days even when the brief retains a longer trip.

The scheduled release must select the latest tested main, verify its exact CI and Vercel READY identity, repeat a vague prompt through questions and deliberate generation, verify a detailed prompt does not repeat known questions, and exercise saved/account isolation. Preserve the existing free-plan and background-browser constraints and the existing 20 December schedules. Local acceptance, a final commit or push, and hosted publication remain separate facts. The prior 13-issue report remains historical evidence for its own runtime; this report owns the changed first-use flow.
