# USD credit pack replacement

| New offer | Credits | USD price before tax |
| --- | ---: | ---: |
| `credit-10000` | 10,000 | $999 |
| `credit-50000` | 50,000 | $4,999 |
| `credit-100000` | 100,000 | $9,999 |

The apps use fresh IDs for new checkouts. The ledger preserves previous balances and uses the old prices and quantities to settle or reverse existing purchases. The previous Dodo and Whop credit environment bindings remain available for those receipts. Customers still need a signed-in account with active access to buy top-ups. Siftwake displays the planned packs in its credit terms and retains the sales pause while research features have no credit spending.

## Provider setup and evidence

| Gateway | Sandbox | Production |
| --- | --- | --- |
| Dodo | Created all nine app-specific USD products and verified hosted session creation. | Created the new $999 product for each app. The API refused $4,999 because of the business’s cart limit. The larger offers stay off Dodo routing. |
| Kelviq | Created all nine app-specific one-time USD plans. Verified all six VidLash and Gateleaf hosted quotes. Siftwake variants remain drafts. | Created all nine plans in the same publication state. Live checkout still depends on Kelviq business approval and verified USD payouts. |
| Whop | Created all nine hidden USD variants and verified hosted session creation. | Created the $999 variant for all three apps. The account’s $2,500 limit blocked the larger variants, including the bank-only creation request. Whop remains disabled for live routing pending verified USD payouts and successful sandbox card collection. |
| Razorpay | The app’s Razorpay adapter accepts recurring plans. A USD one-time order integration and qualifying account are required for top-ups. | Credit checkout is unavailable. |
| Cashfree | The existing route settles to INR. | Credit checkout is unavailable under the USD-only settlement requirement. |

Run the provider’s catalog command from an app worktree. Gateleaf’s commands live in `src/lib/payments/cli`. Inject keys from private storage.

- Dodo uses `dodo-setup.ts --credits-only` with the existing brand and a private output file. Use `--credit-limit-cents` to seed only variants the account can accept. The command verifies each new product’s exact USD price and leaves subscriptions and webhooks alone.
- Kelviq uses `kelviq-credits.ts sandbox` or `kelviq-credits.ts live`. The script validates the one-time USD price before publishing and keeps Siftwake plans as drafts.
- Whop uses `whop-catalog.ts sandbox all --credits-only` or its `live` equivalent. The command reads the account’s checkout limit and records skipped variants. Keep the verified USD limit in `WHOP_CHECKOUT_LIMIT_CENTS` and configure only the app’s provisioned variant IDs.

Keep other gateway routing weights and payout approval flags as configured. Hosted session checks establish the product and price sent to checkout. A successful charge and ledger grant require separate payment evidence.

[Dodo products](https://docs.dodopayments.com/api-reference/products/create-product) · [Kelviq plan pricing](https://docs.kelviq.com/api-reference/plans/update-plan-prices) · [Whop go-live checks](https://docs.whop.com/developer/payments/go-live-with-payments)
