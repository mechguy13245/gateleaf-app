// Creates or reuses one app's Dodo Payments brand, three monthly USD products
// and webhook endpoint, then writes the app's DODO_* settings to a private file.
//
//   DODO_PAYMENTS_API_KEY=... node --import tsx lib/payments/cli/dodo-setup.ts \
//     --app vidlash --brand VidLash --site https://app.vidlash.si --out ~/.config/vidlash/dodo.env
//
// --webhook-url overrides the endpoint, for example a tunnel to a local app.
//
// Runs in test mode unless DODO_PAYMENTS_ENVIRONMENT=live_mode. It is safe to
// run again: products are matched by their app/plan metadata and the webhook
// by its URL. The API key is never written to the output file.

import { chmodSync, writeFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { CREDIT_PACKS, MONTHLY_PLANS } from "../catalog";
import { DODO_ENV, DODO_WEBHOOK_EVENTS } from "../dodo";
import { BILLING_PATHS } from "../http";

type Json = Record<string, unknown>;

const { values } = parseArgs({
  options: {
    app: { type: "string" },
    brand: { type: "string" },
    site: { type: "string" },
    out: { type: "string" },
    "webhook-url": { type: "string" },
    "support-email": { type: "string" },
    "no-brand": { type: "boolean", default: false },
    "credits-only": { type: "boolean", default: false },
    "credit-limit-cents": { type: "string" },
  },
});

const app = values.app ?? "";
const brandName = values.brand ?? "";
if (!/^[a-z][a-z0-9-]{1,30}$/.test(app) || !brandName || !values.site || !values.out) {
  console.error(
    "Usage: dodo-setup --app <id> --brand <name> --site <https origin> --out <env file>",
  );
  process.exit(2);
}
const site = new URL(values.site).origin;
const apiKey = process.env[DODO_ENV.apiKey]?.trim();
const environment = process.env[DODO_ENV.environment]?.trim() || "test_mode";
if (!apiKey) {
  console.error(`Set ${DODO_ENV.apiKey} in the environment first.`);
  process.exit(2);
}
if (environment !== "test_mode" && environment !== "live_mode") {
  console.error(`${DODO_ENV.environment} must be test_mode or live_mode.`);
  process.exit(2);
}
const override = process.env[DODO_ENV.baseUrl]?.trim();
if (
  override &&
  (environment !== "test_mode" ||
    !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(new URL(override).origin))
) {
  console.error(`${DODO_ENV.baseUrl} is only for a local test-mode stand-in.`);
  process.exit(2);
}
const base = override
  ? new URL(override).origin
  : environment === "live_mode"
    ? "https://live.dodopayments.com"
    : "https://test.dodopayments.com";

async function api(method: string, path: string, body?: Json): Promise<Json> {
  const response = await fetch(base + path, {
    method,
    headers: {
      Authorization: `Bearer ${apiKey}`,
      Accept: "application/json",
      ...(body ? { "Content-Type": "application/json" } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(20_000),
  });
  const text = await response.text();
  let parsed: Json = {};
  try {
    parsed = text ? (JSON.parse(text) as Json) : {};
  } catch {
    // Keep the status below; the body is not needed.
  }
  if (!response.ok) {
    const detail = typeof parsed.message === "string" ? `: ${parsed.message}` : "";
    throw new Error(`${method} ${path.split("?")[0]} returned ${response.status}${detail}`);
  }
  return parsed;
}

function list(value: Json, key: "items" | "data") {
  const items = value[key];
  return Array.isArray(items) ? (items as Json[]) : [];
}

async function brandId() {
  if (values["no-brand"]) return null;
  const brands = list(await api("GET", "/brands"), "items");
  const found = brands.find((brand) => brand.name === brandName && !brand.archived_at);
  if (found) return String(found.brand_id);
  if (values["credits-only"]) throw new Error(`The existing Dodo brand ${brandName} was not found.`);
  try {
    const created = await api("POST", "/brands", {
      name: brandName,
      url: site,
      ...(values["support-email"] ? { support_email: values["support-email"] } : {}),
    });
    return String(created.brand_id);
  } catch (error) {
    console.warn(
      `Could not create the ${brandName} brand (${error instanceof Error ? error.message : error}). ` +
        "Products will use the business's primary brand; rerun with --no-brand to skip this step.",
    );
    return null;
  }
}

async function products(brand: string | null) {
  const existing: Json[] = [];
  for (let page = 0; page < 20; page++) {
    const items = list(
      await api("GET", `/products?page_size=100&page_number=${page}&recurring=true`),
      "items",
    );
    existing.push(...items);
    if (items.length < 100) break;
  }
  const ids: Record<string, string> = {};
  for (const plan of MONTHLY_PLANS) {
    const match = existing.find((product) => {
      const metadata = (product.metadata ?? {}) as Json;
      return metadata.app === app && metadata.plan_key === plan.key;
    });
    if (match) {
      if (
        Number(match.price) !== plan.priceCents ||
        String(match.currency).toUpperCase() !== "USD"
      ) {
        throw new Error(
          `Existing ${brandName} ${plan.name} product ${match.product_id} is not ${plan.priceCents} US cents. ` +
            "Archive it in the dashboard and rerun.",
        );
      }
      ids[plan.key] = String(match.product_id);
      continue;
    }
    const created = await api("POST", "/products", {
      name: `${brandName} ${plan.name}`,
      description: `${brandName} ${plan.name} plan, billed monthly in US dollars.`,
      tax_category: "saas",
      ...(brand ? { brand_id: brand } : {}),
      metadata: { app, plan_key: plan.key },
      price: {
        type: "recurring_price",
        currency: "USD",
        price: plan.priceCents,
        discount: 0,
        purchasing_power_parity: false,
        tax_inclusive: false,
        payment_frequency_count: 1,
        payment_frequency_interval: "Month",
        // The subscription period is when it ends, not how often it charges.
        subscription_period_count: 20,
        subscription_period_interval: "Year",
        trial_period_days: 0,
      },
    });
    ids[plan.key] = String(created.product_id);
  }
  return ids;
}

async function creditProducts(brand: string | null) {
  const limit = Number(values["credit-limit-cents"] ?? Number.MAX_SAFE_INTEGER);
  if (!Number.isSafeInteger(limit) || limit < 1) throw new Error("Invalid Dodo credit price limit.");
  const existing: Json[] = [];
  for (let page = 0; page < 20; page++) {
    const items = list(
      await api("GET", `/products?page_size=100&page_number=${page}&recurring=false`),
      "items",
    );
    existing.push(...items);
    if (items.length < 100) break;
    if (page === 19) throw new Error("The Dodo product list exceeds the catalog search limit.");
  }

  const ids: Record<string, string> = {};
  for (const pack of CREDIT_PACKS) {
    if (pack.priceCents > limit) {
      console.log(`Dodo: skipping ${app}/${pack.id} above the selected account price limit.`);
      continue;
    }
    const matches = existing.filter((product) => {
      const fields = product.metadata as Json | undefined;
      return fields?.app === app && fields.credit_pack === pack.id;
    });
    if (matches.length > 1) throw new Error(`Dodo has multiple products for ${app}/${pack.id}.`);
    const created = matches[0] ?? await api("POST", "/products", {
      name: `${brandName} ${pack.name}`,
      description: `One-time ${brandName} usage credit pack in US dollars.`,
      tax_category: "saas",
      ...(brand ? { brand_id: brand } : {}),
      metadata: { app, credit_pack: pack.id },
      price: {
        type: "one_time_price", currency: "USD", price: pack.priceCents,
        tax_inclusive: false, purchasing_power_parity: false, pay_what_you_want: false, discount: 0,
      },
    });
    const product = await api("GET", `/products/${encodeURIComponent(String(created.product_id))}`);
    const price = product.price as Json | undefined;
    if (product.is_recurring !== false || (brand && product.brand_id !== brand) ||
        price?.type !== "one_time_price" || price.currency !== "USD" || price.price !== pack.priceCents ||
        price.pay_what_you_want !== false || price.purchasing_power_parity !== false ||
        price.tax_inclusive !== false || price.discount !== 0) {
      throw new Error(`Dodo did not confirm the new USD price for ${app}/${pack.id}.`);
    }
    ids[DODO_ENV.credits(pack.credits)] = String(product.product_id);
  }
  return ids;
}

async function webhook() {
  // A tunnel for local sandbox runs can be given explicitly; by default the
  // webhook is the app's own public route.
  const url = values["webhook-url"]
    ? new URL(values["webhook-url"]).toString()
    : new URL(BILLING_PATHS.webhook("dodo"), site).toString();
  const hooks = list(await api("GET", "/webhooks?limit=100"), "data");
  const found = hooks.find((hook) => hook.url === url);
  const id = found
    ? String(found.id)
    : String(
        (
          await api("POST", "/webhooks", {
            url,
            description: `${brandName} billing (${app})`,
            filter_types: [...DODO_WEBHOOK_EVENTS],
            metadata: { app },
          })
        ).id,
      );
  const secret = String(
    (await api("GET", `/webhooks/${encodeURIComponent(id)}/secret`)).secret ?? "",
  );
  if (!secret.startsWith("whsec_")) throw new Error("The webhook signing secret was not returned.");
  return { id, url, secret };
}

async function main() {
  const brand = await brandId();
  if (values["credits-only"]) {
    const bindings = await creditProducts(brand);
    writeFileSync(values.out!, Object.entries(bindings).map(([key, id]) => `${key}=${id}\n`).join(""), { mode: 0o600 });
    chmodSync(values.out!, 0o600);
    console.log(`${app}: verified ${Object.keys(bindings).length} new Dodo USD credit variants in ${environment}.`);
    return;
  }
  const ids = await products(brand);
  const hook = await webhook();
  const lines = [
    `# ${brandName} Dodo Payments settings (${environment}), written by lib/payments/cli/dodo-setup.ts`,
    `${DODO_ENV.environment}=${environment}`,
    ...(brand ? [`${DODO_ENV.brandId}=${brand}`] : []),
    ...MONTHLY_PLANS.map((plan) => `${DODO_ENV.product(plan.key)}=${ids[plan.key]}`),
    `${DODO_ENV.webhookKey}=${hook.secret}`,
    ...(override ? [`${DODO_ENV.baseUrl}=${override}`] : []),
    "PAYMENT_GATEWAYS=dodo:100",
    "",
  ];
  writeFileSync(values.out!, lines.join("\n"), { mode: 0o600 });
  chmodSync(values.out!, 0o600);
  console.log(
    JSON.stringify(
      {
        app,
        environment,
        brand: brand ?? "primary brand",
        products: ids,
        webhook: { id: hook.id, url: hook.url },
        wrote: values.out,
        next: `Add ${DODO_ENV.apiKey} and the lines in ${values.out} to the ${brandName} environment.`,
      },
      null,
      2,
    ),
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
