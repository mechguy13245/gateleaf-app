# Dodo Payments implementation and incident history

This is the reference implementation for the next gateway. Treat the symptoms below as regression scenarios. The [gateway acceptance checklist](gateway-acceptance.md) explains how to prove the same behavior against another provider.

## Integration

- Each product has its own Dodo brand, product IDs, and signing secret. The app opens a hosted Checkout Session with the official Dodo server SDK. It sends the app ID, checkout ID, account ID and plan ID as metadata so a paid order can be tied back to the reserved checkout.
- Monthly Dodo products have a monthly payment frequency and an intentionally long 20-year product subscription period. Setting both values to a month would give a subscription that ends after one billing cycle. Credit products are one-time offers.
- The SDK verifies Dodo's Standard Webhooks signatures on the raw body. Webhook headers and the JSON envelope identify which records to read. Price, currency, customer, settlement, paid period and refund state come from authenticated provider API reads. A payment can be reconciled from a signed event, from the browser return, or during a later billing visit.
- The adapter selects USD, disables customer currency selection and discounts, and defaults the editable billing country to US. The buyer can enter their actual address. Country, currency, and payout currency are separate concepts. Keep Dodo Adaptive Currency off and verify USD settlement and payout separately.
- Configure separate sandbox and live keys, product and brand IDs, and webhook secrets. Use the provider setup script for test catalog changes and verify the hosted checkout before attempting a payment.

[Dodo webhooks](https://docs.dodopayments.com/developer-resources/webhooks) · [Checkout Sessions](https://docs.dodopayments.com/developer-resources/checkout-session) · [Subscription configuration](https://docs.dodopayments.com/developer-resources/subscription-integration-guide)

## Failures and fixes

The checkout dashboard once contained only failed or cancelled sandbox records. A failed or cancelled row proves that no payment was confirmed for that attempt. The specific card, address, or provider rejection reason needs its order or delivery record. The dashboard list alone cannot establish a common root cause.

| Failure or risk | Fix carried forward | Evidence to repeat |
| --- | --- | --- |
| A pricing button opened a review screen, took a second click, or lost the plan through sign-in. | The landing and app offer links go to `/billing/start?plan=`. The handoff starts automatically when signed in, shows a loader, and resumes the selected offer after login. Subscription actions say Get started or Choose plan. Pack actions say Buy now. | App browser pricing tests and a landing-to-app checkout walk with a synthetic guest and a signed-in buyer. |
| An abandoned Starter checkout blocked selecting Business. A lost network response could also create an extra session. | Same-offer retries share the reserved checkout. A stale creator must be fenced. Dodo expires a replaced unused link where it can. Genuine in-flight purchases remain eligible for reconciliation while the ledger prevents overlapping grants. A provider without safe expiry may require completing or expiring the first link. | Shared tests for concurrent starts, lost responses, changing an open offer, and replacing a stale link. |
| A successful-looking return could grant access while money was still processing, or a buyer closed the tab before returning. | Return polling reads provider order state and shows success only after a verified grant. A known checkout can be reconciled on a signed webhook or a later signed-in billing visit. An unavailable or delayed provider leaves the grant pending. | Return-only, webhook-only, pending order, decline, and loss of both return and webhook cases. |
| Several webhook deliveries, or browser polling and the webhook together, could grant a subscription or credits twice. | PostgreSQL claims the event with a retry lease. The grant is also idempotent by verified provider payment ID. Different event IDs for one payment still yield one grant. Failed work releases the claim, expired claims can be reclaimed, and database payment locks protect grant/reversal races. | Shared memory and PostgreSQL contract suites. Replay the same delivery, a second event ID for the same payment, and race it against browser confirmation. |
| A webhook could arrive before the provider exposed the payment or refund, or before the database was ready. | Retry transient readback and write failures. A malformed signature gets rejected. Confirmed permanent mismatches are recorded as rejected. Verify what the provider actually retries and whether replay is available after its retry window. | Early success/reversal followed by successful retry, and interrupted database writes. |
| A full refund arrived before a slower success worker, or a stale success arrived after a refund. | A recorded reversal fences later grants. Repeated reversal processing is idempotent. Partial refunds keep the paid grant. Full refunds and verified lost disputes revoke that payment's grant. | Refund-first, stale-success, partial/full refund, paid renewal, and dispute cases. |
| A wrong owner, another app's product, wrong mode, wrong currency, wrong settlement, a discount/proration, or an invalid billing period could apply incorrectly. | Validate app, account, checkout, subscription, customer, mode and catalog. Check USD customer charge and settlement, exact pre-tax cents, and one confirmed monthly service period. Verify matching one-time product and quantity for packs. | Shared rejection tests and gateway fixture cases. Include unauthorized return-polling access and direct API requests. |
| Missed renewal/refund webhooks left an expired subscription or stale access. | Billing visits re-read the current payment, or look up the latest paid invoice/order for the exact existing subscription when its grant has expired. Period-end cancellation stops renewal and retains the paid month. A failed renewal does not create a new paid period. | Shared reconciliation suite and an adapter-specific missed-renewal test. Verify that refunded or wrong-subscription entries do not grant a new period. |
| Guests or unpaid accounts could follow a saved credit link. Some Siftwake users could buy credits that the product did not spend. | Check active access in the checkout API and the store. Check account ownership when resuming and hide sales links from public pages. Siftwake discloses that top-ups only add to the balance. Saved links show the disclosure and require an explicit purchase click. | Authenticated credit purchase, guest/direct POST rejection, expired access, duplicate credit grant and reversal. Siftwake pricing tests cover double clicks, inactive plans and an unavailable gateway. |
| Real checkouts could be blocked by Dodo website review, even with valid live credentials. Root and app hostnames are reviewed separately. | The Dodo adapter checks the configured live checkout host and matching brand before sending a buyer to sign in. Fit the user message to review status versus provider failure. Keep public product output, AI disclosures, pricing, support and policies reachable without a session. | DNS/TLS checks of the exact hostname, provider dashboard state for that domain, and a guest checkout block test. |
| The hosted billing form presented an unintended country or implied a conversion. | Default to editable United States, request USD explicitly, and keep the buyer's actual country editable. Verify checkout quote, order amount and settlement. | Request-shape contract test and a sandbox card checkout with an actual test address. |

## Code history

- [Invoice and webhook coordination, SDK verification, stale-grant fixes](https://github.com/mechguy13245/vidlash/commit/d9873b3)
- [Serialize concurrent event processing](https://github.com/mechguy13245/vidlash/commit/f9038db)
- [Live review checks and verified-grant confirmation](https://github.com/mechguy13245/vidlash/commit/2fa1dfe)
- [One-click checkout and paid-account credit eligibility](https://github.com/mechguy13245/vidlash/commit/3727831)
- [Selectable billing country preset](https://github.com/mechguy13245/vidlash/commit/96d773e)
- [Changing plans with an unused checkout](https://github.com/mechguy13245/vidlash/commit/81973e0)
- [Siftwake public review pages and credit-sales pause](https://github.com/mechguy13245/siftwake-app/commit/1cc9de8)
- [Gateleaf refund and cancellation support](https://github.com/mechguy13245/gateleaf-landing/commit/087f661)

## Switching paid plans

An active Dodo subscriber can choose a different tier at full monthly price. The server pins checkout to Dodo and tags it with the current paid invoice. A verified new payment replaces only that invoice's access in the same transaction as the new grant. Unused credits remain. There is no refund or proration. A decline or abandoned checkout leaves the original subscription alone.

After commit, cancel the replaced subscription. If Dodo cannot confirm cancellation, payment webhook retries repeat that step without granting again. Check both subscription IDs if delivery retries are exhausted. Replay the failed payment event after restoring access. Test a declined switch, successful retry, duplicate delivery and same-tier rejection before enabling this for another provider.

## Expired checkout retry, 1 January 2027

An unused $999 VidLash credit session remained open locally after Dodo's expiry time. Asking Dodo to expire it again returned HTTP 409 CHECKOUT_SESSION_NOT_OPEN, trapping the buyer. On conflict, retrieve the same session and require a past expires_at with explicit null payment_id and payment_status before releasing it. A conflict, local age, or missing payment information alone is insufficient. Exercise a retry against both stores and keep pending payments protected.
