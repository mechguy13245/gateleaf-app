// Gateleaf billing on a disposable in-process PostgreSQL (PGlite): applies the
// real migrations, runs a paid month through the shared payments core against
// the local Dodo stand-in, and checks that only gateleaf_billing can reach
// billing rows. No network or credentials.
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { PGlite } from "@electric-sql/pglite";
import { DodoGateway, type DodoConfig } from "../src/lib/payments/dodo";
import {
  billingTablesSql,
  PostgresBillingStore,
} from "../src/lib/payments/postgres-store";
import { BillingService } from "../src/lib/payments/service";
import { pgliteClient } from "../src/lib/payments/sql-clients";
import {
  startFakeDodo,
  type FakeDodo,
} from "../src/lib/payments/testing/fake-dodo";
import { plans as displayed } from "../src/lib/pricing";
import { GATELEAF_PLANS } from "../src/lib/server/billing";

const db = new PGlite();
let fake: FakeDodo;
let service: BillingService;

before(async () => {
  await db.exec(
    "CREATE ROLE anon; CREATE ROLE authenticated; CREATE ROLE gateleaf_app;",
  );
  await db.exec(
    await readFile(
      "supabase/migrations/202612190001_gateleaf_postgres.sql",
      "utf8",
    ),
  );
  const billing = await readFile(
    "supabase/migrations/202612200001_gateleaf_billing.sql",
    "utf8",
  );
  await db.exec(billing);
  await db.exec(billing);
  fake = await startFakeDodo();
  const products = Object.fromEntries(
    GATELEAF_PLANS.map((plan) => [
      plan.key,
      fake.addProduct({
        name: `Gateleaf ${plan.name}`,
        priceCents: plan.priceCents,
      }).product_id,
    ]),
  ) as DodoConfig["products"];
  service = new BillingService({
    app: "gateleaf",
    plans: GATELEAF_PLANS,
    store: new PostgresBillingStore(pgliteClient(db), "gateleaf"),
    gateways: [
      new DodoGateway({
        apiKey: fake.apiKey,
        webhookKey: fake.addWebhook("http://127.0.0.1:9/unused").secret,
        environment: "test_mode",
        products,
        brandId: null,
        baseUrl: fake.url,
      }),
    ],
  });
});

after(async () => {
  await fake?.close();
  await db.close();
});

test("the pricing dialog shows the shared USD catalog", () => {
  assert.deepEqual(
    displayed.map((plan) => [plan.name, plan.priceCents]),
    GATELEAF_PLANS.map((plan) => [plan.name, plan.priceCents]),
  );
  assert.deepEqual(
    GATELEAF_PLANS.map((plan) => plan.priceCents),
    [9_900, 49_900, 99_900],
  );
});

test("the migration ships the generated shared billing tables", async () => {
  const sql = await readFile(
    "supabase/migrations/202612200001_gateleaf_billing.sql",
    "utf8",
  );
  assert.ok(
    sql.includes(billingTablesSql("gateleaf", "gateleaf_billing")),
    "regenerate the billing migration",
  );
});

test("a paid month is recorded by the billing role and confirmed on return", async () => {
  await db.exec("SET ROLE gateleaf_billing");
  try {
    const started = await service.startCheckout({
      user: { id: "gateleaf-user-1" },
      planId: "business",
      returnUrl: (id) =>
        `https://gateleaf.example/billing/return?checkout=${id}`,
      cancelUrl: "https://gateleaf.example/#pricing",
    });
    const request = fake.requests.find((item) => item.path === "/checkouts");
    assert.equal(
      (request?.body as { customer?: unknown }).customer,
      undefined,
      "Gateleaf has no email to prefill; checkout asks for one",
    );
    await fake.pay(new URL(started.url).pathname.split("/").pop()!, {
      email: "traveller@example.com",
    });
    const outcome = await service.confirmCheckout(
      "gateleaf-user-1",
      started.checkoutId,
    );
    assert.equal(outcome.status, "paid");
    assert.equal(outcome.planName, "Business");
    const status = await service.status("gateleaf-user-1");
    assert.equal(status.current?.planId, "business");
    assert.equal(status.live, false);
  } finally {
    await db.exec("RESET ROLE");
  }
});

test("the runtime and API roles cannot read billing rows", async () => {
  for (const role of ["gateleaf_app", "anon", "authenticated"]) {
    await db.exec(`SET ROLE ${role}`);
    try {
      await assert.rejects(
        db.query("SELECT * FROM gateleaf.billing_periods"),
        /permission denied/,
      );
    } finally {
      await db.exec("RESET ROLE");
    }
  }
});
