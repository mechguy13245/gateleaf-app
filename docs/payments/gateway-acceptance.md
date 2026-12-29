# Acceptance checklist for a new payment gateway

Run this checklist for each adapter and each app it will serve. Copy the relevant [Dodo regressions](dodo-history.md#failures-and-fixes) into the provider test plan. Reuse the shared service and ledger. Keep unsupported cases and pending provider requirements visible in the release evidence.

## Requirements before wiring

1. Verify from the provider's current docs and account settings that a customer can pay in USD and the verified merchant can receive USD. Check whether currency can change after the customer selects a billing country. A sandbox account does not establish live merchant eligibility or bank settlement.
2. Confirm hosted checkout, recurring invoices, paid-time boundaries, refunds and disputes, signed notifications, and the customer portal or stop-renewal API. Add one-time packs only where the app sells them and the provider can link the order to the exact checkout and credit bundle.
3. Confirm the provider's real API shapes with a sandbox purchase. Capture only redacted fields needed by the adapter. Dodo webhook signatures and Kelviq webhook signatures are different. SDK signatures, retry windows, timestamps, and event IDs must follow each vendor's contract.
4. Create a separate published catalog per app and environment. Verify the remote pricing interval, the amount in cents, discount/trial behavior, tax treatment, and product-to-plan mapping. Verify the purchased plan cannot silently switch in checkout. Reject an order that conflicts with the reserved offer even if the UI allowed a change.

## Regression matrix

| Scenario | Required outcome |
| --- | --- |
| Each subscription CTA on each app and landing page | One click begins the handoff for the actual tier, a loader is visible during the transition, a guest can sign in and resume the same tier, and a signed-in buyer reaches the expected hosted plan. |
| Sandbox success with and without the return page | A paid order and matching recurring subscription produce one correct paid month. A return before provider finalization stays pending. Signed webhooks and account status can finish the same checkout. |
| Decline, canceled or abandoned checkout, 3DS, provider timeout | The buyer sees a retry or cancellation path. None of these alone creates an entitlement or a second charge. Include a reconnect after a closed browser and an expired link. |
| Retry the start and switch tiers mid-checkout | An identical concurrent start or a lost response does not create multiple payable links. The different-offer path either retires the previous unused link safely or explains why the buyer must finish the open checkout. |
| Replay and race | Repeat the same signed delivery, send a different event ID for the same payment, race webhook versus return, and retry after a database failure. Only one row and one entitlement change are applied. An unsigned request, modified body, expired signature, or signed provider sample cannot grant access. |
| Currency, product, amount, period, owner and mode | Reject non-USD charge, non-USD or unverified live settlement, wrong pretax amount, proration, wrong interval, wrong owner, another app's product, mismatched purchase quantity, and sandbox data crossing into live. Confirm tax added on top is accepted when the base amount matches. |
| Renewal and payment recovery | A paid renewal gives the next monthly period. Failure or required authentication gives no new paid period. Recover a paid renewal even if its delivery is lost. Use an exact subscription-and-customer match; a newer order for the same customer on another subscription is irrelevant. |
| Refund, dispute and cancellation | Period-end cancellation stops future renewals while leaving paid access to the verified end. A partial refund keeps the grant. A full refund or lost dispute reverses the relevant grant once. Retry a reversal arriving before payment confirmation. Recheck a missed recurring reversal on a billing visit. |
| Credits | Only an active eligible subscriber can buy or resume a pack. The provider order matches the app's pack and USD amount. Two deliveries yield one grant. A full refund reverses it. Verify direct API calls as well as the UI gate. |
| Portal and auth | Management uses the original provider. Only the correct account can confirm checkout or manage a subscription. Guest links, invalid browser origins, and signed requests for another account keep billing data private. |
| Routing and isolation | Verify weighted boundaries, zero weight, and missing-provider configuration. Switching new routing preserves the original provider's renewals and refund handling. Restricted roles and mode-specific rows prevent cross-app or sandbox-to-live access. |

## Run and record

From an app's checkout, set the source directory to the shared payment implementation and run the same suite used by all three apps.

```sh
billing_dir=lib/payments
# Gateleaf uses billing_dir=src/lib/payments.
node --import tsx --test "$billing_dir/payments.test.ts"
node "$billing_dir/cli/manifest.mjs"
```

Add provider-specific fixtures to that suite for behaviors the shared implementation cannot infer, such as event mappings, provider session expiry, amount units, and the remote order readback. Use the PostgreSQL/PGlite tests for transaction and role boundaries. A fixture can fast-forward a monthly renewal or reproduce a race. A real sandbox test proves the provider API, hosted UX and signed delivery wiring. Record those categories separately.

When checking an actual app, record the source revision, served URL, environment, app, offer, expected and actual amount/currency, order status, signature delivery result, grant or reversal, and any case still pending. Use synthetic customers. Record IDs in private evidence only. Keep real keys, webhook bodies with customer data, and real financial details out of Git.

Before adding a positive live routing weight, verify the exact production checkout hostname, active provider approval, USD payout readiness, app-restricted production database, live webhook endpoint and credentials, and the deployed revision. After deployment, check the resulting runtime provider state. A build, a published catalog, or a prepared key alone does not establish that live sales work. Keep the provider's weight at zero or omit it from routing until the account is ready.

[Kelviq sandbox cards](https://docs.kelviq.com/guides/test-payments) · [Kelviq webhooks](https://docs.kelviq.com/guides/webhooks) · [Dodo website approval](https://docs.dodopayments.com/miscellaneous/verification-process#website-approval)
