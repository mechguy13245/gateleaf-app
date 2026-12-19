# Context-first Japan planning — 19 December 2026

The user rejected the static “Building your plan” wait and the generic first-week outline returned before Gateleaf knew their dates or companions. Decisions GL-026–GL-029 supersede the earlier outline-first choice in GL-017. The earlier tests established generation, refinement and recovery; they did not establish sufficient personalization before generation. That was a missing acceptance criterion.

## Source and release identity

- Runtime source: `9e5a5b1ac3aa9a0ac4ebdd6593580a401f06964b`.
- Production build: `qicMDye_5VlMq1MCL_Zeh`.
- Central live-provider acceptance: isolated guest workspace at `http://localhost:3033`, using the configured Amazon Bedrock provider and background T3 preview tabs.
- Localhost 3026 refresh and complete browser acceptance are pending the coordinator's final amendment below. Production publication remains in the existing 20 December 18:15 IST release / 20:15 IST recovery window. No paid upgrade, new schedule, shared Auth change or production deployment is part of this local change.

## Adopted experience

1. Read the supplied request as a brief. Missing timing, duration, companions and optional preferences remain empty; the extraction must quote supplied wording rather than invent seven days, solo travel or a departure city.
2. Ask only missing timing, duration and companions, one question at a time. Flexible dates and deliberately unsure answers are valid. Exact dates are not mandatory.
3. Show an editable brief and optional starting city, interests, budget and pace. Existing optional choices appear in a compact summary rather than a long open form. The traveler explicitly chooses **Build my Japan plan**.
4. Show animated travel artwork, phase-specific guidance that changes every five seconds, elapsed waiting time and a prominent Stop control. Scroll the loader into view. After 30 seconds explain the delay and recovery. These are waiting messages, not fabricated location detection, live search, percentages or completed backend steps. Reduced motion and restrained status announcements are supported.
5. Retain eligible context through reload, cancellation and retry using the existing tab/account boundaries. Reworking after refinement extracts only the new answers before merging them with reviewed choices; old original wording cannot overwrite a corrected companion choice.

A complete unambiguous ISO date range supplies inclusive arrival/departure days when no separate duration was stated. If extraction repeats that same date range as the duration, the UI converts it to the same inclusive day count. A stated different duration or an explicit unsure choice is retained. Date-span differences remain visible at review. The brief accepts a longer trip; a generated outline still covers at most 21 days, disclosed before generation. Suggestions do not become confirmed booking facts.

## Acceptance evidence

- Full lint, TypeScript and production build passed. The full unit run passed 280 cases with one existing hosted-only skip; all 48 focused planning/context/draft cases passed after the integration corrections.
- Existing evidence evaluations passed 56 cases; extended evaluations passed 300 cases / 2,166 checks. All 100 extended browser journeys passed on this runtime.
- The new browser suite covers vague prompts at 320/375/1280 widths, fully supplied context, unsure answers, exact-date duration, 30-day requests, companion correction, refinement/rework precedence, retries, sensitive context, reload, account changes, delayed responses, timed messages, reduced motion and cancellation. Final central result is recorded below after completion.
- Live vague input: `Help me plan a journey to Japan.` The brief response returned all seven context fields empty (HTTP 200, approximately 3.8 seconds). No outline appeared before questions or final submission.
- Selected brief: flexible timing; 10 days; family with two adults and one child; departure Delhi; food, parks and quiet neighborhoods; relaxed pace. The subsequent live itinerary response returned ten numbered days (HTTP 200, approximately 8.3 seconds), retaining the family/interest context and flexible dates. No uploads or sign-in were needed.
- A detailed ISO-date request is also exercised on mobile to verify direct review, inclusive duration and prefilled choices. Its final observation is recorded in the closure amendment.

The live model output is a provisional suggestion. These checks do not establish current transport times, attraction suitability, prices, reservations, weather or visa eligibility. There is no live travel-data integration or completed human participant study. Model suggestions still need traveler review; a successful context flow is not a claim that every suggested route is independently verified.

## Corrections found during acceptance

Independent review found and corrected stale companion descriptions when changing category, pressure to shorten a longer trip, redundant duration questions for complete dates, and old prompt wording replacing reviewed choices after refinement. The live walkthrough also moved the loader and Stop into view and compacted the populated preference review.

An initial browser run could not locate the custom duration field by its concise accessible name; the field now has a precise label and a separately described hint. A later run exposed test selectors matching both the trip heading and the result heading, plus selectors that did not account for optional preferences being collapsed. The assertions were scoped to the actual planner/result and summary controls. Runtime privacy, outline or account checks were not weakened. Failed/interrupted-run evidence is retained separately from the final result in the coordinator's local acceptance directory.

## Hosted acceptance still required

The scheduled release must select the latest tested main, verify exact Vercel READY identity, repeat a vague prompt through questions and deliberate generation, verify a detailed prompt does not repeat known questions, and exercise saved/account isolation. Preserve the free-plan and background-browser constraints. The prior 13-issue report remains historical evidence for its own runtime; this report owns the changed first-use flow.
