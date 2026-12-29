import { z } from "zod";
import { CREDIT_PACKS } from "../catalog";

const appNames = { vidlash: "VidLash", gateleaf: "Gateleaf", siftwake: "Siftwake" };
const [mode] = process.argv.slice(2);
const apiKey = process.env.KELVIQ_SERVER_API_KEY?.trim();
if (!apiKey || (mode !== "sandbox" && mode !== "live")) {
  throw new Error("Set KELVIQ_SERVER_API_KEY and pass sandbox or live.");
}
const base = mode === "live" ? "https://api.kelviq.com/api/v1/" : "https://sandboxapi.kelviq.com/api/v1/";
const productSchema = z.object({ id: z.string().uuid(), identifier: z.string() });
const planSchema = z.object({
  identifier: z.string(), isLatest: z.boolean(), isVisible: z.boolean(), product: productSchema,
});
const priceSchema = z.object({
  currency: z.string(), priceType: z.string(), enabled: z.boolean(), freeTrial: z.boolean(),
  taxBehavior: z.string(),
  chargeCatalogPrice: z.array(z.object({
    feature: z.unknown(), priceModel: z.string(),
    charges: z.array(z.object({
      chargePeriod: z.string(), priceData: z.object({ amount: z.coerce.number() }),
    })),
  })),
});

async function api<T>(path: string, schema: z.ZodType<T>, body?: object) {
  const response = await fetch(base + path, {
    method: body ? "POST" : "GET", redirect: "error", signal: AbortSignal.timeout(15_000),
    headers: { Authorization: "Bearer " + apiKey, Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!response.ok) throw new Error(`Kelviq ${path.split("?")[0]} returned ${response.status}.`);
  return schema.parse(await response.json());
}

async function list<T>(path: string, schema: z.ZodType<T>) {
  const results: T[] = [];
  const join = path.includes("?") ? "&" : "?";
  for (let page = 1; page <= 20; page++) {
    const envelope = await api(path + join + `page_size=100&page=${page}`,
      z.object({ results: z.array(schema), next: z.string().nullish() }));
    results.push(...envelope.results);
    if (!envelope.next) return results;
  }
  throw new Error(`Kelviq catalog listing exceeded the search limit for ${path}.`);
}

async function main() {
  const products = await list("catalog/products/", productSchema);
  const bindings: Record<string, { [packId: string]: { identifier: string; published: boolean } }> = {};

  for (const [app, name] of Object.entries(appNames)) {
    const slug = `${app}-large-credit-packs`;
    const product = products.find((item) => item.identifier === slug) ??
      await api("catalog/products/", productSchema, {
        name: `${name} Credit Packs`, identifier: slug, taxCode: "saas",
        description: `${name} prepaid software usage credits in USD.`,
      });
    const existing = await list(`catalog/plans/?product_id=${product.id}`, planSchema);
    bindings[app] = {};

    for (const pack of CREDIT_PACKS) {
      const identifier = `${app}-${pack.id}`;
      const old = existing.find((item) => item.identifier === identifier);
      const created = old ?? await api("catalog/plans/", planSchema, {
        product: product.id, name: pack.name, identifier, isVisible: false,
        description: `One-time purchase of ${pack.name} for ${name}.`,
        metadata: { app, credit_pack: pack.id },
      });
      const path = `catalog/plans/${encodeURIComponent(identifier)}/`;
      if (created.identifier !== identifier || created.product.id !== product.id || created.isVisible)
        throw new Error(`Kelviq returned a mismatched catalog plan for ${identifier}.`);
      let prices = await list(path + "prices/", priceSchema);
      if (!created.isLatest && prices.length === 0) {
        await api(path + "prices/bulk/", z.object({ prices: z.array(priceSchema) }), {
          prices: [{
            priceType: "PAID", currency: "USD", enabled: true, freeTrial: false,
            taxBehavior: "EXCLUSIVE",
            chargeCatalogPrice: [{
              feature: null, priceModel: "FLAT",
              charges: [{ chargePeriod: "ONE_TIME", priceData: { amount: pack.priceCents / 100 } }],
            }],
          }],
        });
        prices = await list(path + "prices/", priceSchema);
      }
      const [price] = prices;
      const charge = price?.chargeCatalogPrice[0];
      if (prices.length !== 1 || price.currency !== "USD" || price.priceType !== "PAID" ||
          !price.enabled || price.freeTrial || price.taxBehavior !== "EXCLUSIVE" ||
          price.chargeCatalogPrice.length !== 1 || charge.feature != null || charge.priceModel !== "FLAT" ||
          charge.charges.length !== 1 || charge.charges[0].chargePeriod !== "ONE_TIME" ||
          charge.charges[0].priceData.amount !== pack.priceCents / 100) {
        throw new Error(`Kelviq did not confirm the USD one-time price for ${identifier}.`);
      }

      // Siftwake's product still does not spend credits. Stage its plans as drafts.
      if (!created.isLatest && app !== "siftwake") {
        await api(path + "publish/", z.object({ status: z.literal("published") }), {
          updateFeatures: false, updatePricing: false,
        });
      }
      const verified = await api(path, planSchema);
      if (verified.identifier !== identifier || verified.isLatest !== (app !== "siftwake"))
        throw new Error(`Unexpected Kelviq publication state for ${identifier}.`);
      bindings[app][pack.id] = { identifier, published: verified.isLatest };
    }
  }

  console.log(JSON.stringify({ mode, apps: bindings }, null, 2));
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : "Kelviq catalog setup failed.");
  process.exitCode = 1;
});
