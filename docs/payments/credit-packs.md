# USD credit pack replacement

| New offer | Credits | Listed in USD | Checkout in USD before tax |
| --- | ---: | ---: | ---: |
| `credit-10000` | 10,000 | $999 | $999 |
| `credit-50000-1999` | 50,000 | $1,999 | $1,999 |
| `credit-100000-2999` | 100,000 | $2,999 | $2,999 |

The repriced offers use fresh IDs for new checkouts. The ledger preserves previous balances and uses the original prices and quantities to settle or reverse existing purchases. Keep the previous Dodo and Whop credit environment bindings for those receipts. The display and checkout use the same USD price before tax. Customers need a signed-in account with active access to buy top-ups. Siftwake discloses that credits only increase the studio balance. Unavailable packs remain visible with their prices.

## Provider setup and evidence

| Gateway | Sandbox | Production |
| --- | --- | --- |
| Dodo | Verified all nine USD quotes. | The $999, $1,999 and $2,999 packs have verified live USD prices in all three brands. The VidLash and Gateleaf app domains are approved. Siftwake’s domain appeal is pending. |
| Kelviq | All nine USD plans are published and priced for checkout. | All nine USD plans are published and priced, including the $2,999 pack. Live app routing requires merchant approval and verified USD payouts. |
| Whop | Verified all nine USD variants. | Verified the $999 and $1,999 variants for all three apps. The account’s $2,500 limit excludes the $2,999 offer. Live routing requires verified USD payouts and successful sandbox card collection. |
| Razorpay | The app’s Razorpay adapter accepts recurring plans. A USD one-time order integration and qualifying account are required for top-ups. | Credit checkout is unavailable. |
| Cashfree | The existing route settles to INR. | Credit checkout is unavailable under the USD-only settlement requirement. |

Run the provider’s catalog command from an app worktree. Gateleaf’s commands live in `src/lib/payments/cli`. Inject keys from private storage.

- Dodo uses `dodo-setup.ts --credits-only` with the existing brand and a private output file. Use `--credit-limit-cents` to seed only variants the account can accept. Use `DODO_PAYMENTS_CREDITS_50000_1999` and `DODO_PAYMENTS_CREDITS_100000_2999` for the larger packs. The command verifies each product’s exact USD price and leaves subscriptions and webhooks alone.
- Kelviq uses `kelviq-credits.ts sandbox` or `kelviq-credits.ts live`. The script validates the one-time USD price before publishing each plan. The app’s payout verification flag and routing weights control customer access.
- Whop uses `whop-catalog.ts sandbox all --credits-only` or its `live` equivalent. The command reads the account’s checkout limit and records skipped variants. Keep the verified USD limit in `WHOP_CHECKOUT_LIMIT_CENTS` and configure only the app’s provisioned variant IDs.

Keep gateway routing weights and payout approval flags as configured until the release conditions are met. Hosted session checks establish the product and price sent to checkout. A successful charge and ledger grant require separate payment evidence. The automated billing suite checks that the ledger accepts 299,900 cents and rejects 499,900 cents for the latest largest pack.

[Dodo products](https://docs.dodopayments.com/api-reference/products/create-product) · [Kelviq plan pricing](https://docs.kelviq.com/api-reference/plans/update-plan-prices) · [Whop go-live checks](https://docs.whop.com/developer/payments/go-live-with-payments)
