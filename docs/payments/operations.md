# Payment operations and release evidence

## Provider status as of 29 December 2026

| Gateway | Scope | Recorded evidence and outstanding items |
| --- | --- | --- |
| Dodo Payments | Hosted subscriptions and supported one-time packs | Components, SDK signature verification, memory and PostgreSQL tests, and local stand-in checkout are in the repository. Live checkout on any host depends on that host's Dodo brand and website approval. Failed/cancelled historical sandbox rows do not establish a paid run for those attempts. |
| Razorpay | USD monthly subscription adapter and weighted routing | The shared adapter has signed-event, USD settlement, return, renewal, decline, cancellation, refund, and lost-dispute fixture evidence. A qualifying US account and real merchant sandbox acceptance are separate checks. |
| Kelviq | Hosted subscriptions for all three apps, packs for VidLash and Gateleaf | Sandbox test cards completed a subscription for each app. Sandbox credit purchases granted 100 credits in VidLash and Gateleaf. A declined card created no grant. Refund testing covered a retained partial credit grant and full credit/subscription reversals. Provider-signed checkout, invoice, refund, and subscription events reached the isolated sandbox listener. Scheduled cancellation preserved the paid month. Portal links returned signed sandbox sessions. Monthly renewal and lost-webhook cases use provider-contract fixtures. |
| Whop | Hosted subscriptions and supported one-time packs | All 15 sandbox checkout links opened through the API. Signed provider tests reached the three rehearsal endpoints. Sandbox card collection returned HTTP 403, and production payouts are disabled pending verification. See [Whop release evidence](whop.md#release-evidence). |
| Cashfree | Excluded from purchase routing | The published model reviewed for this integration did not meet USD-to-USD settlement. Eligibility needs fresh evidence before this can change. |

On 29 December production app builds containing the Kelviq adapter were verified for VidLash `2ec18b2`, Gateleaf `c95c452`, and Siftwake `9ba462e`. The Kelviq live catalog has the nine monthly plans and six one-time packs. The production server key and per-app webhook signing secrets were staged in Vercel. The new live webhook endpoints and checkout routing remain disabled pending Kelviq business approval and a verified connected USD payout account. The live dashboard showed **Verify your business** as the next setup step. The sandbox rehearsal endpoint was temporary and disabled after the test.

[Dodo website approval](https://docs.dodopayments.com/miscellaneous/verification-process#if-a-domain-fails) · [Kelviq payouts and currency](https://docs.kelviq.com/payouts/overview)

## Safe environments and configuration

- Use a separate project or local data directory for a rehearsal. Supply the server API key and webhook secret from private storage. Sandbox hosted payment URLs and production hosted URLs are different. Never use a live payment instrument for a sandbox check.
- `BILLING_DATABASE_URL` must use the app's restricted billing role. Keep the owner and Supabase API roles out of runtime checkout. Verify mode-specific data by looking at a sandbox grant and confirming it cannot activate live access.
- Dodo uses `DODO_PAYMENTS_ENVIRONMENT`, `DODO_PAYMENTS_API_KEY`, `DODO_PAYMENTS_WEBHOOK_KEY`, approved brand and product IDs. The Dodo setup CLI writes settings to a private file. Its fake Dodo command exercises the entire local lifecycle without an external payment.
- Kelviq uses `KELVIQ_ENVIRONMENT`, `KELVIQ_SERVER_API_KEY`, and `KELVIQ_WEBHOOK_SECRET`. Live requires `KELVIQ_USD_PAYOUT_VERIFIED=1` only after verifying approval and the connected USD account. A matching USD entry in the financial ledger is also required before a live grant. The client API key is unnecessary for this server-created hosted flow.
- Weighted routing defaults are in `router.ts`. Read the actual deployment configuration before claiming which providers receive traffic.

## Triage by symptom

**No checkout opens.** Check the offer URL, browser network response, sign-in state, trusted app origin, deployment environment, provider eligibility and remote catalog. For Dodo, check the specific brand and exact hostname. A working `www` page can coexist with broken DNS or TLS on the bare domain. Dodo normalizes `www` and reviews app subdomains separately. In the previous review, Siftwake and Gateleaf bare domains were unreachable and Siftwake's app needed more public product, AI, pricing, and policy information. The public evidence was deployed. Verify DNS, HTTPS and current dashboard approval before changing production routing. [Siftwake sample and AI disclosure](https://app.siftwake.org/sample-brief) · [Siftwake pricing and credit terms](https://app.siftwake.org/pricing#credit-terms) · [Gateleaf refunds and cancellation](https://www.gateleaf.org/terms#refunds)

**Payment shown at provider, access still pending.** Use the app checkout ID and the provider's order, currency, status, subscription period, and delivery logs. Confirm that the test/live mode and account match. Query billing or reopen the confirmation page to reconcile. If the provider's page says payment was confirmed but the API still says pending, wait for authoritative order finalization. Preserve the existing order and avoid asking the customer to pay again.

**A webhook failed.** Check the response and provider delivery logs before replaying. A signature failure needs the correct endpoint secret, unmodified raw request and matching timestamp rule. A temporary provider read or database failure needs a retry. A duplicate has a successful response and needs no manual grant. A permanent mismatch needs investigation in the provider dashboard. There is no safe bypass that grants from the raw webhook body.

**Duplicate charge, wrong currency, or wrong offer.** The service can reject an extra charge without refunding the money automatically. A provider's successful charge and an app entitlement are separate records. Investigate the original provider order and apply any refund through that provider. Reconcile the refund and check that the grant is revoked once. Preserve the event and payment records for support; do not edit a balance directly to hide the discrepancy.

**Disable new routing during an incident.** Set that provider's routing weight to zero or remove its weight. Keep credentials, adapter and webhook endpoint available for any existing subscriptions, returns, renewals and refunds. Verify exact production revision and effective new-checkout routing after deployment.

## Handoff for the next provider

Record the provider's remote product IDs and signing secrets privately. In this folder record the provider, app, environments, date, revision, fixture suite results, sandbox cases completed, unsupported or untested cases, and conditions still blocking live activation. Keep temporary callback URLs and customer-readable receipts out of version control. Update the [incident log](dodo-history.md) whenever a failure turns into a repeatable regression.

## Siftwake balance-only credit packs, 29 December 2026

A browser completed Starter and one 100-credit purchase from the app through Dodo test mode using an isolated local ledger. The balance changed from 0 to 100 and remained 100 after reloading the receipt. The studio showed the same balance. The other two pack prices and product mappings were checked separately. No live payment was made. Live checkout requires approval for the exact app host. Siftwake does not yet spend credits.
