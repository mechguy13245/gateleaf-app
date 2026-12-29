import { z } from "zod";
import { CREDIT_PACKS, MONTHLY_PLANS } from "../catalog";
import { createWhopClient } from "../providers/whop";

const apps = { vidlash: "VidLash", gateleaf: "Gateleaf", siftwake: "Siftwake" } as const;
async function main() {
  const [mode, selected, option] = process.argv.slice(2);
  const creditsOnly = option === "--credits-only";
  const apiKey = process.env.WHOP_API_KEY;
  const accountId = process.env.WHOP_ACCOUNT_ID;
  if (!apiKey || !accountId || (mode !== "sandbox" && mode !== "live") ||
      !(selected === "all" || Object.hasOwn(apps, selected ?? "")) || (option && !creditsOnly)) {
    throw new Error("Usage: WHOP_API_KEY and WHOP_ACCOUNT_ID, then whop-catalog.ts <sandbox|live> <app|all> [--credits-only].");
  }
  const client = createWhopClient(apiKey, mode === "live");
  const account = await client.accounts.retrieve({ id: accountId });
  const controls = z.object({
    checkout_limit: z.object({ currency: z.literal("usd"), amount: z.string() }),
  }).safeParse(account.payment_controls);
  const limitCents = controls.success ? Math.round(Number(controls.data.checkout_limit.amount) * 100) : 0;
  if (!Number.isSafeInteger(limitCents) || limitCents <= 0)
    throw new Error("Whop did not report the account’s USD checkout limit.");
  const appNames = selected === "all" ? Object.keys(apps) : [selected];
  const results: Record<string, Record<string, string>> = {};
  const skipped: { app: string; offer: string; priceCents: number }[] = [];

  for (const name of appNames as (keyof typeof apps)[]) {
    const bindings: Record<string, string> = {};
    const groups = [
      { label: "Subscriptions", monthly: true, offers: MONTHLY_PLANS.map((plan) => ({ ...plan, id: plan.key })) },
      { label: "Credits", monthly: false, offers: CREDIT_PACKS },
    ].filter((group) => !creditsOnly || !group.monthly);
    for (const { label, monthly, offers } of groups) {
      const title = `${apps[name]} ${label}`;
      const matches = [];
      for await (const item of await client.products.list({ account_id: accountId, query: title, first: 25 })) {
        if (item.title === title) matches.push(item);
      }
      if (matches.length > 1) throw new Error(`${title} matches multiple Whop products.`);
      const product = matches[0] ?? await client.products.create({
        account_id: accountId, title, visibility: "hidden", collect_shipping_address: false,
        custom_cta: monthly ? "subscribe" : "purchase",
        description: monthly ? `Access to ${apps[name]} browser-based software.`
          : `Usage credits for active ${apps[name]} subscribers.`,
      }, { idempotencyKey: `helion-${name}-${label.toLowerCase()}-v1` });
      const existing = [];
      for await (const variant of await client.variants.list({
        account_id: accountId, product_ids: [product.id], first: 25,
      })) existing.push(variant);

      for (const offer of offers) {
        const price = offer.priceCents / 100;
        if (offer.priceCents > limitCents) {
          skipped.push({ app: name, offer: offer.id, priceCents: offer.priceCents });
          continue;
        }
        const sku = `helion-${name}-${offer.id}`;
        const sameOffer = existing.filter((variant) => variant.sku === sku || (monthly && variant.title === offer.name));
        if (sameOffer.length > 1) throw new Error(`${sku} matches multiple Whop variants.`);
        const variant = sameOffer[0] ?? await client.variants.create({
          account_id: accountId, product_id: product.id, title: offer.name, sku,
          visibility: "hidden", release_method: "buy_now", currency: "usd",
          billing_type: monthly ? "renewal" : "one_time",
          billing_period: monthly ? 30 : null, initial_price: monthly ? 0 : price,
          renewal_price: monthly ? price : 0, trial_period_days: null,
          unlimited_stock: true, adaptive_pricing_enabled: false,
          allow_multiple_quantity: false, offer_cancel_discount: false,
        }, { idempotencyKey: `${sku}-usd-v2` });
        const due = variant.initial_price_due;
        if (variant.currency !== "usd" || variant.adaptive_pricing_enabled !== false ||
            variant.allow_multiple_quantity !== false || variant.expiration_days != null ||
            variant.visibility !== "hidden" || variant.release_method !== "buy_now" ||
            variant.billing_type !== (monthly ? "renewal" : "one_time") || !!variant.trial_period_days ||
            !due || due.currency !== "usd" || Number(due.amount) !== price ||
            (monthly && (variant.initial_price !== 0 || variant.renewal_price !== price || variant.billing_period !== 30))) {
          throw new Error(`${sku} does not match the checkout catalog. Check the variant in Whop.`);
        }
        bindings[`WHOP_VARIANT_${offer.id.toUpperCase().replaceAll("-", "_")}`] = variant.id;
      }
    }
    results[name] = bindings;
  }

  console.log(JSON.stringify({ mode, accountId, limitCents, apps: results, skipped }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Whop catalog setup failed.");
  process.exitCode = 1;
});
