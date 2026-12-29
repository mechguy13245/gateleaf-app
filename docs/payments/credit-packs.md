# USD credit pack replacement

| New offer | Credits | Listed in USD | Checkout in USD before tax |
| --- | ---: | ---: | ---: |
| `credit-10000` | 10,000 | $999 | $999 |
| `credit-50000-2999` | 50,000 | $2,999 | $2,999 |
| `credit-100000-4998` | 100,000 | $4,999 | $4,998 |

The repriced offers use fresh IDs for new checkouts. The ledger preserves previous balances and uses the original prices and quantities to settle or reverse existing purchases. Keep the previous Dodo and Whop credit environment bindings for those receipts. The largest pack discloses both the listed price and the checkout price. Its provider catalog and grant verification use 499,800 USD cents before tax. Customers need a signed-in account with active access to buy top-ups. Siftwake discloses that credits only increase the studio balance. Unavailable packs remain visible with their prices.

## Provider setup and evidence

| Gateway | Sandbox | Production |
| --- | --- | --- |
| Dodo | Verified all nine USD quotes and hosted session links. | The $999 and $2,999 packs have verified live USD prices in all three brands. The VidLash and Gateleaf app domains are approved. Siftwake’s app domain failed review. The $4,998 product returned HTTP 422 because of the business’s cart limit. |
| Kelviq | All nine USD plans are published and priced for checkout. | All nine USD plans are published and priced, including the $4,998 pack. Live app routing requires merchant approval and verified USD payouts. |
| Whop | Verified all nine USD hosted checkout configurations. | Verified the $999 variant for all three apps. The account’s $2,500 limit excludes both larger offers. Live routing requires verified USD payouts and successful sandbox card collection. |
| Razorpay | The app’s Razorpay adapter accepts recurring plans. A USD one-time order integration and qualifying account are required for top-ups. | Credit checkout is unavailable. |
| Cashfree | The existing route settles to INR. | Credit checkout is unavailable under the USD-only settlement requirement. |

Run the provider’s catalog command from an app worktree. Gateleaf’s commands live in `src/lib/payments/cli`. Inject keys from private storage.

- Dodo uses `dodo-setup.ts --credits-only` with the existing brand and a private output file. Use `--credit-limit-cents` to seed only variants the account can accept. Use the new `DODO_PAYMENTS_CREDITS_50000_2999` binding for the middle pack. Set `DODO_PAYMENTS_CREDITS_100000_4998` only after Dodo accepts that product. The command verifies each product’s exact USD price and leaves subscriptions and webhooks alone.
- Kelviq uses `kelviq-credits.ts sandbox` or `kelviq-credits.ts live`. The script validates the one-time USD price before publishing each plan. The app’s payout verification flag and routing weights control customer access.
- Whop uses `whop-catalog.ts sandbox all --credits-only` or its `live` equivalent. The command reads the account’s checkout limit and records skipped variants. Keep the verified USD limit in `WHOP_CHECKOUT_LIMIT_CENTS` and configure only the app’s provisioned variant IDs.

Keep gateway routing weights and payout approval flags as configured until the release conditions are met. Hosted session checks establish the product and price sent to checkout. A successful charge and ledger grant require separate payment evidence. The automated billing suite checks that the ledger accepts 499,800 cents and rejects 499,900 cents for the latest largest pack.

[Dodo products](https://docs.dodopayments.com/api-reference/products/create-product) · [Kelviq plan pricing](https://docs.kelviq.com/api-reference/plans/update-plan-prices) · [Whop go-live checks](https://docs.whop.com/developer/payments/go-live-with-payments)
