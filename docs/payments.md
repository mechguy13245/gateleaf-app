# Payments

Start with the [shared payments engineering handoff](payments/README.md) for incident history, new gateway acceptance, and current release evidence. This page records app-specific setup.

The shared core supports [Razorpay U.S. and weighted routing](../src/lib/payments/README.md#razorpay-setup)
alongside Dodo Payments. Cashfree is excluded by the USD settlement policy.
The setup below covers Dodo Payments.

VidLash, Gateleaf and Siftwake share one payments core, `src/lib/payments`,
which is byte-for-byte identical in all three repositories (see
[its README](../src/lib/payments/README.md)). This page covers Gateleaf's
wiring. Decision [GL-090](decisions.md#gl-090--usd-monthly-plans-through-the-shared-dodo-payments-checkout)
records why Gateleaf sells the same plans as the other two apps.

## What customers buy

| Plan | Price |
| --- | ---: |
| Starter (`starter`) | $99 / month |
| Business (`business`) | $499 / month |
| Enterprise (`enterprise`) | $999 / month |

Prices are in **US dollars only**. Checkout sends `billing_currency: USD`,
turns off currency selection and discount codes, and every payment is read back
from Dodo and checked for USD and the exact plan amount before the plan turns
on. Tax may be added on top by Dodo as merchant of record. Active subscribers can buy separate credit packs. The monthly price does not include a credit grant.

## AI credit use

Apply [the usage migration](../supabase/migrations/202612300001_gateleaf_ai_usage.sql) after the billing migration and **before deploying this app**. It runs under the migration administrator. Only the billing role needs runtime table access. Existing grants, receipts, offers and prices stay intact. There is no retroactive charge. Check the balance in Pricing before and after a synthetic request in test mode.

- A signed-in traveller spends one credit for each completed plan or refinement, each successfully reviewed file or pasted note, and each itinerary rewrite that returns one or more usable changes. A rewrite is charged once for the preview, regardless of how many days the traveller accepts.
- Guest planning and guest rewrites remain free. Collecting a brief, manual edits, local cleanup and export do not spend credits. The sign-in requirement for document review remains. A signed-in traveller without an available credit gets HTTP 402 before inference. A subscription is required to buy a pack. Previously purchased credits remain usable after cancellation.
- Each request reserves one credit. Provider retries and outline repairs share the same reservation. Failure or cancellation before completion releases the hold. An abandoned hold expires after three minutes. The available balance subtracts completed charges and unexpired holds from unrevoked grants in the same billing mode. A reversal can leave past use above grants. The displayed balance bottoms out at zero.
- A client can reuse the same UUID v4 in the Idempotency-Key header for a transport retry. Active and completed duplicates return HTTP 409. A new explicit submission has a new key. A lost response after server completion may still have incurred a charge. The ledger records no AI output to replay.
- For local testing use the isolated fixtures in [usage.test.ts](../tests/usage.test.ts). Test-mode balances in local memory reset on restart. Do not give a hosted deployment a memory fallback.

## Account closure

The deletion form directs subscribers to Pricing and Manage billing. The server checks the billing ledger after reauthentication. It blocks deletion for open checkouts, potentially renewing subscriptions and paid periods missing their subscription. A confirmed stop at period end permits deletion. A failed lookup leaves the workspace intact. For an unresolved checkout, verify the provider status and reconcile it before retrying deletion. Contact team@helion.agency for assistance. Deleting a workspace removes access to the remaining balance and does not erase accounting records.

## Flow

1. The pricing dialog (`src/components/Pricing.tsx`, also at `/#pricing`)
   calls `POST /api/billing/checkout { planId }` and sends the browser to
   Dodo's hosted checkout. Signed-out visitors see **Sign in**; Gateleaf
   accounts have no email, so Dodo's page asks for one.
2. After paying, Dodo returns the customer to `/billing/return?checkout=<id>`.
   That page polls `GET /api/billing/checkout?id=`, which reads the payment
   back from Dodo and applies it without waiting for the webhook.
3. Dodo also calls `POST /api/billing/webhooks/dodo` (Standard Webhooks
   signature). Duplicates and retries are recorded once in `billing_events`.
4. **Manage billing** opens Dodo's customer portal (cancel, change card,
   invoices) and returns to `/#pricing`. Cancelling keeps the plan until the
   paid month ends. A full refund or a lost dispute ends that month.

Test-mode and live-mode rows are kept apart; a test payment never shows as a
live plan.

## Settings

| Variable | Notes |
| --- | --- |
| `DODO_PAYMENTS_API_KEY` | Secret. Test-mode key for the sandbox, live key for production. |
| `DODO_PAYMENTS_WEBHOOK_KEY` | Secret `whsec_…` of Gateleaf's own webhook endpoint. |
| `DODO_PAYMENTS_ENVIRONMENT` | `test_mode` (default) or `live_mode`. |
| `DODO_PAYMENTS_PRODUCT_STARTER`, `_BUSINESS`, `_ENTERPRISE` | Gateleaf's product IDs. |
| `DODO_PAYMENTS_BRAND_ID` | Gateleaf's brand in the shared Dodo business. |
| `PAYMENT_GATEWAYS` | `dodo:100`. Later gateways are added with weights. |
| `BILLING_DATABASE_URL` | Secret. The `gateleaf_billing` login, never `gateleaf_app`. `GATELEAF_DATABASE_SSL_CA` applies to it too. |

Local SQLite runs without `BILLING_DATABASE_URL` keep billing in memory (reset
on restart). Hosted runs without it keep checkout closed.

## Database (shared Supabase project)

Apply [202612200001_gateleaf_billing.sql](../supabase/migrations/202612200001_gateleaf_billing.sql)
as the owner after `202612190001_gateleaf_postgres.sql`. It creates the five
billing tables in the `gateleaf` schema and the `gateleaf_billing` role without
a login; `gateleaf_app` gains nothing. Then enable the billing login privately
(`ALTER ROLE gateleaf_billing LOGIN PASSWORD '<private>'`). VidLash and
Siftwake use the same tables in their own schemas, and no billing role can read
another app's schema.

## Dodo dashboard (one business, three brands)

1. Keep **Adaptive Currency off** and choose a **USD payout account**.
2. With the test-mode key in the environment, create Gateleaf's brand,
   products and webhook, and write the settings to a private file:

   ```sh
   DODO_PAYMENTS_API_KEY=... node --import tsx src/lib/payments/cli/dodo-setup.ts \
     --app gateleaf --brand Gateleaf --site https://gateleaf-app.vercel.app \
     --out ~/.config/gateleaf/dodo-test.env
   ```

   Repeat with `DODO_PAYMENTS_ENVIRONMENT=live_mode` and the live key for
   production. Leave plan changes and discount codes off.

## Testing

- `npm test` includes the shared contract tests, the manifest check that keeps
  the folder identical, and `tests/billing.test.ts` (both migrations on PGlite,
  a paid month recorded by `gateleaf_billing`, no access for `gateleaf_app`,
  `anon` or `authenticated`).
- `tests/e2e/pricing.spec.ts` checks the USD plans and that checkout stays
  closed without Dodo settings.
- Local rehearsal without a sandbox key:

  ```sh
  node --import tsx src/lib/payments/cli/fake-dodo.ts --port 4790 --env-dir /tmp/dodo \
    --app gateleaf=Gateleaf=http://127.0.0.1:3026
  set -a; . /tmp/dodo/gateleaf.env; set +a; GATELEAF_DATA_DIR=/tmp/gateleaf-billing npm run dev
  ```

  Use a separate `GATELEAF_DATA_DIR` so your own local trips are untouched.
  Pay with `4242 4242 4242 4242`; `4000 0000 0000 0002` is declined.

## Operations

Rejected payments (wrong currency or amount, overlapping subscription) are
acknowledged so Dodo stops retrying, logged as `[gateleaf billing] Payment not
applied` and kept in `gateleaf.billing_events` (`outcome LIKE 'rejected:%'`).
Refund those in the Dodo dashboard.
