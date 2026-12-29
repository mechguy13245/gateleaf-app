# Payments engineering handoff

Start here before changing checkout, onboarding a gateway, or investigating a missing grant in VidLash, Gateleaf, or Siftwake.

- [Dodo implementation and incident history](dodo-history.md) records the customer-facing failures, fixes, and regression tests.
- [Gateway acceptance](gateway-acceptance.md) is the test plan for each new adapter.
- [Credit pack replacement](credit-packs.md) records the new USD offers and gateway limits.
- [Whop setup and release checks](whop.md) covers hosted checkout, variant pricing and provider verification.
- [Operations and release status](operations.md) covers environments, verification, recovery, and the most recent evidence.

## Ownership and source of truth

| App | Checkout host | Shared core in that repo | App wiring | Billing data |
| --- | --- | --- | --- | --- |
| VidLash | `app.vidlash.si` | `lib/payments` | `lib/billing/payments.ts` | Supabase schema `vidlash`, restricted role `vidlash_billing` |
| Gateleaf | `app.gateleaf.org` | `src/lib/payments` | `src/lib/server/billing.ts` | Supabase schema `gateleaf`, restricted role `gateleaf_billing` |
| Siftwake | `app.siftwake.org` | `lib/payments` | `lib/server/billing.ts` | Supabase schema `siftwake`, restricted role `siftwake_billing` |

The three payment core directories are byte-for-byte copies. Update one copy, sync the changes to the other two, and check that all three `MANIFEST.sha256` files match. Keep app-specific account resolution, public hosts, and entitlement hooks in the app wiring. Keep this handoff folder identical in all three repositories so fixes and release evidence have one description. Keep existing app setup notes for migrations and local startup.

## Catalog and payment ownership

- Monthly subscriptions are Starter **$99**, Business **$499**, and Enterprise **$999**, in USD before applicable tax. Stable app IDs come from each app's binding of `catalog.ts`. VidLash keeps its original IDs for existing paid periods.
- One-time credit packs charge **10,000 / $999**, **50,000 / $2,999**, and **100,000 / $4,998** in USD. The largest pack shows a $4,999 list price and discloses its $4,998 checkout price. Buying or resuming a pack requires a signed-in account and a current paid period. Public landing pages sell subscriptions. VidLash spends credits in its creation and export workflows. Gateleaf records top-ups in its own ledger. Siftwake discloses that purchases only increase its studio balance and its research tools cannot spend credits yet.
- Both customer charge and merchant payout must be USD. A checkout displaying dollars is evidence of charge currency only. Verify the provider ledger currency and the real payout account separately.
- `PAYMENT_GATEWAYS` weights choose among eligible providers on a **new** checkout. The selected provider stays attached to that checkout, subscription, invoices, refunds, disputes, and management portal. Configuration can remove a provider from new routing while its existing subscriptions still reconcile.
- Test and live credentials, catalog IDs, webhooks, payment rows, and entitlements are separated. Hosted billing requires the restricted database connection. Local isolated rehearsals can use the in-memory store.

## Runtime flow

1. Pricing buttons start checkout with a single click and show progress while opening the gateway. External plan links go to `/billing/start?plan=<key>`. Existing app sessions carry through and guests retain their offer through sign-in. Saved credit links require an explicit purchase action. Credit packs without an eligible gateway show their prices and omit the purchase action.
2. `POST /api/billing/checkout` validates the origin, account, offer, and credit eligibility. The service checks provider availability, reserves a row, and stores the provider session and launch details before navigating the browser.
3. `/billing/return?checkout=<id>` polls the account-scoped status endpoint. The provider's signed webhook can drive the same reconciliation in parallel. A browser success URL, a subscription lifecycle event, or a visible payment-success message alone grants nothing.
4. The adapter reads the payment back from the provider. The service verifies identity and mode, USD currency and settlement, the exact price excluding tax, the plan or pack, and the paid monthly period when applicable. The shared database records the verified grant and prevents duplicate or overlapping grants.
5. A billing visit can repair a pending checkout and a missed subscription renewal or reversal. `Manage billing` goes to the original provider. Period-end cancellation retains the paid month. Full refunds and lost disputes reverse the applicable grant. Partial refunds preserve it.

## Where to change code

| Concern | File within the shared core |
| --- | --- |
| Catalog, adapter contract, supported provider IDs | `catalog.ts`, `types.ts` |
| Configuration and weighted routing | `index.ts`, `router.ts` |
| HTTP contract, checkout and return logic | `http.ts`, `checkout-start.tsx`, `client.ts`, `service.ts` |
| Transactional state, receipt deduplication, negative grants | `postgres-store.ts`, `memory-store.ts` |
| Provider SDK and wire formats | `providers/<provider>/index.ts` |
| Dodo catalog/rehearsal commands | `cli/dodo-setup.ts`, `cli/fake-dodo.ts` |
| Executable regressions | `payments.test.ts`, `providers/*/*.test.ts` |

App webhook routes are mounted at `/api/billing/webhooks/<provider>`. The HTTP layer verifies the raw-body signature before processing an event. Provider responses used for billing are parsed as data and reduced to the shared types.
