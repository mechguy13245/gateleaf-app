# Ten-traveler usability test

Run after the hosting and privacy review in [operations](operations.md). Recruit ten consenting travelers preparing Japanese tourism paperwork. Include first-time applicants, multi-city trips, people preparing separate family checklists, and people correcting previously filed information. Use the supplied fictional examples. Do not collect passport scans, personal bookings, recordings or real application numbers.

Give each person a clean browser and a short goal. Let them work without coaching. Record the first point where they hesitate, ask for help or lose a change. Stop if real private documents appear.

**Protocol correction, 19 December 2026:** the original tasks below began with known stays and missed the [prompt-first failure](ux-audit-2026-12-19.md). Before revealing any example, upload instructions or controls, start with an uncoached goal such as “Help me plan a journey to Japan.” Include someone with no bookings and unknown dates, someone with approximate duration/interests, and someone bringing existing confirmations. Ask them to explain what the product expects and what they would do next. Do not supply the missing dates or redirect them to the sample to manufacture success. The prompt-first requirement is accepted but not implemented; record that block honestly until the [acceptance gate](product-contract.md#ux-acceptance-gate) passes.

Record served revision, viewport, account state, exact synthetic starting goal, assistance and outcome. The following remain separate paperwork tasks for participants who reach that stage; success at them does not erase failure at the initial goal.

1. Start with two nights in Tokyo and two in Kyoto, with a missing Kyoto contact number. Time how long it takes to see a useful checklist or a checked itinerary.
2. Correct the missing contact, then update the Kyoto property. Ask which days and printouts changed. Undo once and apply the intended change.
3. Prepare the daily schedule. Close after the saved indicator appears and reopen. Check the active field, entered text and completed checklist items.
4. Download a reviewed schedule and the correct traveler’s print list. Ask what still needs to be submitted manually.
5. Record a fictional filing, change the departure date, compare versions and draft a reply to a fictional request. Confirm which version the filing office received. Delete the trip.

Record timings and observations on a participant number only. Count assistance whenever the facilitator gives a procedural hint. Ask how confident the participant feels about what to do next and what they would remove. Delete test accounts after the session.

| Measure | Initial target |
| --- | --- |
| First useful result | Under one minute |
| Simple reviewed schedule | Under five minutes |
| Taps from flagged issue to its field | One |
| Repeated questions about entered details | Zero |
| Lost saved edits | Zero |
| Complete without procedural help | At least nine of ten |

Keep human outcomes separate from [automated scenarios](extended-evaluation.md). Reproduce observed failures with fictional inputs, add a regression and rerun the affected workflow before expanding the pilot.
