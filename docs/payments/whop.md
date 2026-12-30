# Whop Payments

Whop uses each app’s existing pricing links, account-bound hosted checkout and billing ledger. VidLash, Gateleaf and Siftwake each have Starter, Business and Enterprise variants. VidLash and Gateleaf also have three one-time credit packs. Siftwake’s sales pause continues at its existing credit entry points.

## Set up each environment

Use separate Whop sandbox and production accounts, API keys, variant IDs and webhook secrets. Run `node --import tsx lib/payments/cli/whop-catalog.ts sandbox all` with `WHOP_API_KEY` and `WHOP_ACCOUNT_ID` supplied through private environment storage. Gateleaf’s copy lives under `src/lib/payments`. The command returns the app-specific bindings. Store its output privately. Use the `live` argument for the production catalog. The command reuses matching hidden products and variants and checks existing prices before writing bindings.

- Monthly variants use a 30-day renewal interval and a zero initial fee. Whop adds the fee to the first renewal charge, so the first charge and renewals use the same $99, $499 or $999 base price.
- The current one-time credit catalog charges $999, $1,999 and $2,999. Production Whop has a $2,500 account limit. Configure the verified limit in cents as `WHOP_CHECKOUT_LIMIT_CENTS` before enabling live credit checkout. The catalog disables adaptive pricing, multiple quantity, free trials and cancellation discounts. Keep promotions off these offers. The US-dollar catalog is separate from each buyer’s actual billing country and applicable tax. [Credit catalog](credit-packs.md)
- Configure `WHOP_ENVIRONMENT`, `WHOP_API_KEY`, `WHOP_ACCOUNT_ID`, `WHOP_WEBHOOK_SECRET` and the app’s `WHOP_VARIANT_*` bindings. The checkout SDK version and webhook pin are in the adapter.
- Set each app’s endpoint to `/api/billing/webhooks/whop` and use the events exported by the adapter. Whop’s SDK verifies the raw-body signature using the endpoint’s `ws_` secret verbatim. The verifier accepts the signed account ID in the envelope or the signed resource. It ignores deliveries outside the expected account.
- Give the runtime key the scopes for checkout creation, readback and retirement, payment and member readback, dispute readback, and membership updates for period-end cancellation. Catalog and webhook provisioning need additional scopes. Whop uses the original membership for cancelling renewal.

[Whop sandbox](https://docs.whop.com/developer/guides/sandbox) · [Subscriptions](https://docs.whop.com/developer/payments/sell-a-subscription) · [Whop webhooks](https://docs.whop.com/developer/guides/webhooks)

## Fulfillment and recovery

Checkout creation uses the reserved checkout ID as the Whop idempotency key. The app checks the returned variant and hosted origin before opening checkout. A declined card or outstanding authentication can resume the same link. The service holds an unfinished Whop checkout before switching offers because the URL can still collect a payment. After recording a valid grant, the app removes the reusable checkout configuration.

A signed event or the return page triggers authenticated payment readback. The app checks Whop’s charge and settlement currencies, exact pre-tax price, owner and variant. A subscription grant also requires the latest paid charge on the exact membership and evidence that the charge falls in its current monthly period. This prevents older events from granting the latest period. If the buyer returns before that state is visible, the app waits for payment confirmation. The ledger deduplicates replays and verifies reversals.

## Release evidence

On 29 December 2026, Whop accepted the nine sandbox subscription variants and six sandbox credit variants, and returned hosted checkout links for all 15. The signed provider test reached all three temporary app handlers and was acknowledged without granting access. The browser displayed the correct VidLash Starter USD quote. Both documented test cards hit `collection failed (403)` before Whop recorded a payment. SDK fixtures cover successful readback, failed-attempt resumption, duplicate deliveries, wrong currency, stale renewal periods and partial and full refunds. A completed hosted sandbox payment and corresponding grant remain unverified.

All 15 hidden production variants are staged. The three production webhook endpoints are disabled and the app-specific keys and variant bindings are staged on the Helion Vercel projects.

Helion’s production Whop account reports business verification as incomplete, standard payouts as inactive and payouts as disabled. Keep Whop’s live routing weight at zero until verification succeeds, the connected bank account is confirmed for USD payouts, and the hosted sandbox payment and grant pass. Set `WHOP_USD_PAYOUT_VERIFIED=1` only after those checks.
