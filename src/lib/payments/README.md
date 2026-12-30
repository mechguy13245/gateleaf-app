# Shared payments core

This folder is **byte-for-byte identical** in VidLash (`lib/payments`), Gateleaf
(`src/lib/payments`) and Siftwake (`lib/payments`). Change it in one app, copy
the folder to the other two and update `MANIFEST.sha256` in all three
(`node lib/payments/cli/manifest.mjs --write`, or the `src/lib/...` path in Gateleaf). Each app's test
run fails when its copy drifts from the manifest.

## What it does

- Sells the same three monthly plans in every app: Starter $99, Business $499 and
  Enterprise $999, **in US dollars only**.
- Opens Dodo's hosted checkout or Razorpay Standard Checkout. Both return to
  `/billing/return?checkout=<id>` for server-side confirmation.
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
| `POST /api/billing/checkout` `{ planId }` | Start checkout. Returns the checkout ID and return link or provider launch details.                           |
| `GET /api/billing/checkout?id=`           | Return-page polling. Applies a succeeded payment without waiting for the webhook. |
| `GET /api/billing/status`                 | Plans, the current paid month and subscription state.                             |
| `POST /api/billing/portal`                | Open Dodo’s portal or return the Razorpay management action.                    |
| `DELETE /api/billing/portal`              | Stop Razorpay renewals for the confirmed subscription.                            |
| `POST /api/billing/webhooks/dodo`         | Signed Dodo Payments webhooks (Standard Webhooks).                                |
| `POST /api/billing/webhooks/razorpay`     | Signed Razorpay payment, subscription, refund and dispute events.                 |
| `/billing/return`                         | The page customers land on after paying.                                          |

## Gateways and routing

New checkouts select a configured gateway at random. By default Dodo and
Razorpay have equal weights. Set `PAYMENT_GATEWAYS=dodo:60,razorpay:40` to
change the split, or set a weight to zero to stop new checkouts on that
gateway. Weight changes do not move existing subscriptions. Keep the
original gateway configured so it can process renewals, refunds and
cancellations. All configured providers in one app must use the same mode.

Each provider lives under `providers/`. The shared `PaymentGateway` interface
owns checkout, verification, event normalization and subscription management.
The shared service owns plan eligibility, paid periods, customer ownership,
retry handling and weighted routing.

## Settings (same names in every app)

| Variable                                                    | Notes                                                                                                                                               |
| ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- |
| `PAYMENT_GATEWAYS`                                          | Default `dodo:1,razorpay:1`.                                                                                                                                 |
| `DODO_PAYMENTS_API_KEY`                                     | Secret. Test-mode key for sandbox, live key for production.                                                                                         |
| `DODO_PAYMENTS_WEBHOOK_KEY`                                 | Secret `whsec_…` of **this app's** webhook endpoint.                                                                                                |
| `DODO_PAYMENTS_ENVIRONMENT`                                 | `test_mode` (default) or `live_mode`.                                                                                                               |
| `DODO_PAYMENTS_PRODUCT_STARTER`, `_BUSINESS`, `_ENTERPRISE` | This app's product IDs.                                                                                                                             |
| `DODO_PAYMENTS_BRAND_ID`                                    | Required for live Dodo checkout. Other brands' events are ignored early.                                                                                  |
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

## Production checkout

Each landing page links to the matching app at `/billing?plan=starter`,
`business` or `enterprise`. The app confirms the offer and signed-in account.
Only the server holds the payment credentials. A visit alone creates no session.
Use `PAYMENT_GATEWAYS=dodo:1` for a Dodo-only rollout.

Register the landing site and app subdomain with the corresponding Dodo brand.
The server checks the exact app host and brand status before starting live
checkout. It caches the result for up to 60 seconds. The return screen waits
for a verified paid period. Refreshing it performs no new credit grant.
Status checks reconcile delayed checkout and subscription events. Webhooks
remain necessary for changes while customers are away. Reversal records keep
a delayed success delivery from restoring refunded access.

## Razorpay setup

1. Use a [Razorpay U.S. subscription account](https://razorpay.com/us/subscriptions/)
   with verified [USD settlement](https://razorpay.com/us/payment-methods/).
   The [India subscription flow](https://razorpay.com/blog/international-subscriptions-india)
   settles in INR and does not meet this requirement.
2. Create three distinct monthly USD plans with the shared catalog prices.
   Set `RAZORPAY_PLAN_STARTER`, `RAZORPAY_PLAN_BUSINESS`, and
   `RAZORPAY_PLAN_ENTERPRISE` to each app's plan IDs.
3. Set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and
   `RAZORPAY_WEBHOOK_SECRET` as server environment variables. Start with an
   `rzp_test_` key ID. The API key prefix selects test or live mode.
4. Set `RAZORPAY_ACCOUNT_COUNTRY=US` and `RAZORPAY_SETTLEMENT_CURRENCY=USD`
   after confirming the account setup. These settings record merchant
   configuration. Checkout verifies the remote plan's USD currency, monthly
   interval and amount before creating a subscription.
5. Register this app's `/api/billing/webhooks/razorpay` endpoint with the events
   in `RAZORPAY_WEBHOOK_EVENTS`. The endpoint verifies the raw request signature.
   The return page and event handler use the provider API to confirm a captured
   payment and its paid subscription invoice. Manage billing lets the account
   owner stop future renewal and keep access for the paid month.

## Cashfree eligibility

Cashfree’s [International Payment Gateway](https://www.cashfree.com/international-payment-gateway/)
settles to INR. Its [PA-CB Import route](https://www.cashfree.com/accept-international-payments-from-india/)
collects in INR. Routing recognizes the name `cashfree` and excludes it while
the USD charge and USD settlement requirements apply. A compatible
subscription product and its merchant API would be needed before adding
Cashfree checkout.

## Storage

`billingTablesSql(schema, role)` creates `billing_checkouts`, `billing_customers`,
`billing_subscriptions`, `billing_periods`, `billing_reversals` and `billing_events` in the app's own
schema with row security, and grants them only to the app's billing role. Each
app commits the generated SQL as a migration. Apply it with an owner session,
then give the billing role a login with a private password.

## Testing without a sandbox key

`testing/fake-dodo.ts` is a local stand-in for the Dodo API, hosted checkout
page, customer portal and signed webhooks. `cli/fake-dodo.ts` runs it for real
app servers. Card `4242 4242 4242 4242` pays and `4000 0000 0000 0002` is
declined. The shared tests (`payments.test.ts`) cover the full lifecycle against
it, on the in-memory store and on Postgres (PGlite).

The Razorpay contract tests use an in-process API fixture with provider
request and response shapes. They exercise USD plan preflight, weighted
selection, return confirmation, signed events, renewal, declines, cancellation,
refunds and disputes. A provider sandbox run requires merchant test
credentials and hosted webhooks.

## Kelviq hosted checkout

Kelviq is opt-in via `PAYMENT_GATEWAYS`. In an isolated sandbox use
`KELVIQ_ENVIRONMENT=sandbox`, `KELVIQ_SERVER_API_KEY`, `KELVIQ_WEBHOOK_SECRET`
and `PAYMENT_GATEWAYS=kelviq:1`. Leave live gateway credentials out of that
environment. Hosted checkout does not use a browser API key.

Each app has its own Kelviq product and plan identifiers, such as
`vidlash-starter`, `gateleaf-business`, and `siftwake-enterprise`. Publish only a
USD monthly price for each subscription, with no trial, discounts or bundled
add-ons. VidLash and Gateleaf also support the app-prefixed one-time
`credit-10000`, `credit-50000-1999` and `credit-100000-2999` offers. Keep the older
product mappings for receipt reconciliation. Siftwake discloses that credit
purchases only increase its balance until the research tools can spend them.

Register the events exported by `KELVIQ_WEBHOOK_EVENTS` at each app's
`/api/billing/webhooks/kelviq` endpoint. Save the endpoint's signing secret in
that app's server environment. The first purchase is linked to the app through
the provider's checkout-session readback. Renewal orders are linked through
the existing subscription. The order and plan are checked server-side before
applying a grant. An outstanding Kelviq checkout must finish or expire before
a different link is opened, because Kelviq cannot expire it on demand.

For live, verify that the connected bank account receives USD and that
Kelviq's account review allows live sales. Set `KELVIQ_ENVIRONMENT=live`
and `KELVIQ_USD_PAYOUT_VERIFIED=1` only with that evidence. Use the live
server key and the live endpoint's signing secret. A paid live order also
requires a matching USD charge in Kelviq's financial transaction API.
