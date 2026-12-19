# Shared payments core

This folder is **byte-for-byte identical** in VidLash (`lib/payments`), Gateleaf
(`src/lib/payments`) and Siftwake (`lib/payments`). Change it in one app, copy
the folder to the other two and update `MANIFEST.sha256` in all three
(`node lib/payments/cli/manifest.mjs --write`, or the `src/lib/...` path in Gateleaf). Each app's test
run fails when its copy drifts from the manifest.

## What it does

- Sells the same three monthly plans in every app: Starter $99, Business $499 and
  Enterprise $999, **in US dollars only**.
- Opens a hosted, web checkout (Dodo Payments today) and sends the customer back
  to `/billing/return?checkout=<id>`.
- Grants access only from a **paid month**: a payment read back from the gateway
  API that succeeded, was charged in USD, matches the plan's exact price
  (tax may be added on top) and pays for a one-month service period. Webhook
  bodies are never trusted for money; they only say which payment to read.
- Keeps test-mode and live-mode rows apart. A test payment never grants live access.
- Revokes a paid month after a full refund or a lost dispute. Cancelling keeps
  access until the paid month ends.
- Records every webhook delivery once (`billing_events`), so retries and
  duplicates are harmless.

## Routes every app mounts

| Route                                     | Purpose                                                                           |
| ----------------------------------------- | --------------------------------------------------------------------------------- |
| `POST /api/billing/checkout` `{ planId }` | Start a hosted checkout. Returns `{ checkoutId, url }`.                           |
| `GET /api/billing/checkout?id=`           | Return-page polling. Applies a succeeded payment without waiting for the webhook. |
| `GET /api/billing/status`                 | Plans, the current paid month and subscription state.                             |
| `POST /api/billing/portal`                | Link to the gateway's billing portal (cancel, card, invoices).                    |
| `POST /api/billing/webhooks/dodo`         | Signed Dodo Payments webhooks (Standard Webhooks).                                |
| `/billing/return`                         | The page customers land on after paying.                                          |

## Gateways and routing

`PAYMENT_GATEWAYS` spreads **new** checkouts across gateways by weight, for example
`dodo:100` today or `dodo:60,other:40` later. Only gateways with complete
credentials are eligible. A subscription stays with the gateway that took its
first payment for renewals, refunds and the portal.

To add a gateway, implement `PaymentGateway` (`types.ts`) next to `dodo.ts`, add
its ID to `GATEWAY_IDS`, construct it in `gatewaysFromEnv` (`index.ts`), mount
`/api/billing/webhooks/<id>` in each app and extend the shared tests.

## Settings (same names in every app)

| Variable                                                    | Notes                                                                                                                                               |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PAYMENT_GATEWAYS`                                          | Default `dodo:100`.                                                                                                                                 |
| `DODO_PAYMENTS_API_KEY`                                     | Secret. Test-mode key for sandbox, live key for production.                                                                                         |
| `DODO_PAYMENTS_WEBHOOK_KEY`                                 | Secret `whsec_…` of **this app's** webhook endpoint.                                                                                                |
| `DODO_PAYMENTS_ENVIRONMENT`                                 | `test_mode` (default) or `live_mode`.                                                                                                               |
| `DODO_PAYMENTS_PRODUCT_STARTER`, `_BUSINESS`, `_ENTERPRISE` | This app's product IDs.                                                                                                                             |
| `DODO_PAYMENTS_BRAND_ID`                                    | Optional. The app's brand; other brands' events are ignored early.                                                                                  |
| `BILLING_DATABASE_URL`                                      | Secret. The app's billing role in the shared Supabase database. Without it, local runs keep billing in memory and hosted runs keep checkout closed. |

`lib/payments/cli/dodo-setup.ts` creates or reuses the brand, the three products
and the webhook endpoint for one app and writes these settings to a private file.

## Dodo dashboard settings (one business, three brands)

- Keep **Adaptive Currency off** (Settings → Pricing), so customers are charged in
  USD. Checkout also sends `billing_currency: USD` and disables currency selection.
- Choose a **USD payout account** so money settles to the bank in dollars.
- Products bill monthly with a 20-year subscription period. A subscription period
  equal to the billing cycle would end the subscription after one charge.
- Discount codes are off at checkout; the price check would reject discounted payments.
- Leave plan changes off in the customer portal; prorated plan-change charges are
  not applied automatically (they are logged as rejected for review).

## Storage

`billingTablesSql(schema, role)` creates `billing_checkouts`, `billing_customers`,
`billing_subscriptions`, `billing_periods` and `billing_events` in the app's own
schema with row security, and grants them only to the app's billing role. Each
app commits the generated SQL as a migration. Apply it with an owner session,
then give the billing role a login with a private password.

## Testing without a sandbox key

`testing/fake-dodo.ts` is a local stand-in for the Dodo API, hosted checkout
page, customer portal and signed webhooks. `cli/fake-dodo.ts` runs it for real
app servers. Card `4242 4242 4242 4242` pays and `4000 0000 0000 0002` is
declined. The shared tests (`payments.test.ts`) cover the full lifecycle against
it, on the in-memory store and on Postgres (PGlite).
