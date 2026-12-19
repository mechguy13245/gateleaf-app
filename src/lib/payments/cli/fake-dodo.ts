// Runs the local Dodo Payments stand-in for end-to-end checks of one or more
// apps on this machine, and writes each app's DODO_* settings.
//
//   node --import tsx lib/payments/cli/fake-dodo.ts --port 4790 --env-dir /tmp/dodo \
//     --app vidlash=VidLash=http://127.0.0.1:3101 --app gateleaf=Gateleaf=http://127.0.0.1:3126
//
// Lifecycle controls (renewals, refunds, cancellations) are POST /__fake/<action>/<id>.

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import { MONTHLY_PLANS } from "../catalog";
import { DODO_ENV, DODO_WEBHOOK_EVENTS } from "../dodo";
import { BILLING_PATHS } from "../http";
import { startFakeDodo } from "../testing/fake-dodo";

const { values } = parseArgs({
  options: {
    port: { type: "string", default: "4790" },
    "env-dir": { type: "string" },
    app: { type: "string", multiple: true, default: [] },
  },
});

async function main() {
  const fake = await startFakeDodo({
    port: Number(values.port),
    log: (line) => console.log(new Date().toISOString(), line),
  });
  const directory = values["env-dir"];
  if (directory) mkdirSync(directory, { recursive: true, mode: 0o700 });
  for (const spec of values.app ?? []) {
    const [app, name, origin] = spec.split("=");
    if (!app || !name || !origin)
      throw new Error(`Use --app id=Name=http://host:port, got ${spec}`);
    const brand = fake.addBrand(name);
    const ids = Object.fromEntries(
      MONTHLY_PLANS.map((plan) => [
        plan.key,
        fake.addProduct({
          name: `${name} ${plan.name}`,
          priceCents: plan.priceCents,
          brandId: brand.brand_id,
          metadata: { app, plan_key: plan.key },
        }).product_id,
      ]),
    );
    const hook = fake.addWebhook(new URL(BILLING_PATHS.webhook("dodo"), origin).toString(), [
      ...DODO_WEBHOOK_EVENTS,
    ]);
    const lines = [
      `# Local Dodo stand-in for ${name}. Test mode only.`,
      `${DODO_ENV.apiKey}=${fake.apiKey}`,
      `${DODO_ENV.environment}=test_mode`,
      `${DODO_ENV.baseUrl}=${fake.url}`,
      `${DODO_ENV.brandId}=${brand.brand_id}`,
      ...MONTHLY_PLANS.map((plan) => `${DODO_ENV.product(plan.key)}=${ids[plan.key]}`),
      `${DODO_ENV.webhookKey}=${hook.secret}`,
      "PAYMENT_GATEWAYS=dodo:100",
      "",
    ];
    if (directory) writeFileSync(join(directory, `${app}.env`), lines.join("\n"), { mode: 0o600 });
    console.log(`${name}: brand ${brand.brand_id}, webhook ${hook.url}`);
  }
  console.log(`Fake Dodo Payments listening on ${fake.url}`);
  const stop = () => void fake.close().then(() => process.exit(0));
  process.on("SIGINT", stop);
  process.on("SIGTERM", stop);
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
