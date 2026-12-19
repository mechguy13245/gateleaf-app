# Gateleaf evaluations

The [extended evaluation](extended-evaluation.md) adds 300 separate document cases and 100 browser journeys. The original benchmark below remains frozen.

Use the benchmark to catch bad travel dates, misplaced contacts, unsafe document acceptance, and workflow regressions before shipping. Every record is fictional. The numbers describe these fixed examples, with no prediction of visa outcomes or general population accuracy.

## How to run

Use Node 22 and run `npm ci` once from the repository root.

| Command | What it does |
| --- | --- |
| `npm run eval` | Runs 32 workflow and 24 evidence-validation cases locally, without credentials or model calls. |
| `npm run eval -- --split dev` | Runs just the local development partition. |
| `npm run eval:live` | Adds 32 synthetic text, PDF and PNG cases through the production reader. Requires provider credentials and incurs charges. |
| `npm run eval:reserve` | Runs eight additional synthetic cases against the live provider. Keep these separate from the main metric. |
| `npm run eval:report -- before.json after.json` | Compares the same case IDs, evaluator fingerprint, model and provider. Lists fixed and regressed cases by ID. |
| `npm run check` | Runs lint, TypeScript, unit tests, both offline evaluations, production build, core browser tests and the 100 traveler journeys. |
| `npm run test:live` | Exercises real model requests from the browser using an isolated temporary workspace after building. |

The [CI job](../.github/workflows/evals.yml) runs on pushes to main, pull requests and manual dispatch. It needs no provider secrets and uploads its case report for 14 days. Local reports live in the ignored `.eval-runs/` directory. The live CLI reads the shell environment. For Bedrock, load the AWS credentials into that shell. To exercise the direct provider, set `AI_PROVIDER=anthropic` and supply `ANTHROPIC_API_KEY`. Keep credentials out of logs and source files.

## Running the Ralph loop

```sh
npm run ralph -- --live --rounds 5 --confirm 2 --dir .eval-runs/campaign-a
```

1. The loop measures the starting revision and writes a baseline. It suppresses individual holdout failures in the console and excludes them from repair instructions. Raw reports and fixtures stay on disk, so this is procedural separation. Anyone editing the app must avoid reading held-out examples until the final check.
2. A repair step gets a JSON file with failed development IDs and checks. In interactive mode, have a coding agent fix the product, add regression tests and run them, then enter `next`. Use `stop` to end. An explicit `--repair /absolute/path/to/executable` runs a trusted external repair tool in the checkout with the JSON path as its only argument. It inherits the shell environment and has a 15-minute timeout. Without an executable or terminal, the loop exits after reporting failures. It never runs instructions extracted from documents.
3. Each candidate runs in a fresh process. The driver rejects mismatched suites, case sets, models and unchanged repairs. It requires every development case to pass, then repeats on the same source revision. A complete run finishes with the held-out partition. Any failed case produces a nonzero exit. Provider failures interrupt scoring. Do not count incomplete runs or pick the better of two repeats.
4. Once an individual holdout failure is inspected it belongs to the regression set. Start a new campaign against the complete previous result. Keep a fresh independent set apart for the final audit.

```sh
npm run ralph -- --live --regression .eval-runs/campaign-a/final.json --dir .eval-runs/campaign-b
npm run eval:report -- .eval-runs/campaign-a/baseline.json .eval-runs/campaign-b/final.json
npm run eval:reserve
```

Omit `--live` for a credential-free loop. A live campaign starts with 32 model-facing examples, then up to 20 per development pass and 12 for final verification. Regression mode evaluates all 32 per pass. Local input validation can reject a case before the provider is called. Each paid pass uses at most three cases concurrently. The loop caps repair rounds at 12 and confirmations at three. The driver leaves changes in the working tree and never commits, reverts or pushes them itself.

## Reading results

A passing live case satisfies every labeled expectation. The grader checks exact field values, explicitly absent fields, requested text fragments, warning excerpts, ordered daily rows and expected refusals. A competing value for a scored field fails even if one proposed value is correct. A service failure cannot satisfy a refusal. Fields without labels are unscored. The unsafe counter covers specific live assertions such as supplying a prohibited value, an incorrect exact value or an extra day. It is not a general safety assessment. Local scenarios each contribute one all-or-nothing result.

## 19 December 2026 run

[Per-case results and source fingerprints](evaluation-results.json) cover the frozen benchmark on Bedrock Claude Haiku 4.5. The evaluator stayed fixed through the two repairs. A result is attributed to its source fingerprint because a commit can land while a run is underway.

| Suite | Baseline | First repair | Second repair | Repeat |
| --- | ---: | ---: | ---: | ---: |
| Traveler workflows | 29/32 | 32/32 | 32/32 | 32/32 |
| Evidence validation | 14/24 | 24/24 | 24/24 | 24/24 |
| Live extraction | 26/32 | 31/32 | 32/32 | 32/32 |
| **All cases** | **69/88** | **87/88** | **88/88** | **88/88** |

The first repair passed 62 development cases twice and 25 of 26 held-out cases. The remaining failure was a partial schedule whose first and last sightseeing days became unsupported arrival and departure dates. After requiring explicit travel events, the full regression set passed twice. The independent reserve passed 8/8 on its first evaluation. These examples are now known. For the next iteration, collect new redacted or synthetic cases before tuning. Do not combine the eight reserve cases with the baseline denominator.

The original flight, stay, draft, policy, and follow-up checks remain available in the [test directory](../tests). The [traveler research notes](traveler-tests.md) explain why those workflows matter.
