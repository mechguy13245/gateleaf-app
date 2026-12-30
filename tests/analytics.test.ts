import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { runInNewContext } from "node:vm";
import { CREDIT_PACKS } from "../src/lib/payments/catalog";
import { GATEWAY_IDS } from "../src/lib/payments/types";

const source = readFileSync("public/helion-analytics.js", "utf8");

function browser() {
  const jar = new Map<string, string>();
  const events: { distinct_id: string; properties: Record<string, string> }[] = [];
  function open(search = "") {
    const window = new EventTarget();
    const document = Object.assign(new EventTarget(), {
      currentScript: { dataset: { product: "gateleaf", surface: "app", projectToken: "phc_fixture" } },
    });
    Object.defineProperty(document, "cookie", {
      get: () => Array.from(jar, ([key, value]) => key + "=" + value).join("; "),
      set(cookie: string) {
        const [key, value] = cookie.split(";")[0].split("=");
        if (cookie.includes("Max-Age=0")) jar.delete(key);
        else jar.set(key, value);
      },
    });
    runInNewContext(source, {
      window, document, crypto, URLSearchParams, navigator: {}, history: {},
      location: new URL("https://app.gateleaf.org/" + search),
      fetch: async (_url: string, options: RequestInit) => events.push(JSON.parse(String(options.body))),
    });
    return (offer?: string, gateway?: string) => {
      window.dispatchEvent(new CustomEvent("helion:analytics", {
        detail: { event: "checkout opened", offer, gateway },
      }));
    };
  }
  return { open, jar, events };
}

test("an existing tab respects another tab's opt-out and uses a fresh identity on opt-in", () => {
  const { open, jar, events } = browser();
  const capture = open();
  const first = events[0].distinct_id;
  open("?analytics=off");
  capture();
  assert.equal(events.length, 1);
  assert.deepEqual([...jar.keys()], ["helion_analytics_optout"]);
  open("?analytics=on");
  capture();
  assert.equal(events.length, 3);
  assert.notEqual(events[1].distinct_id, first);
  assert.equal(events[2].distinct_id, events[1].distinct_id);
});

test("checkout analytics identify current offers and gateways without sending arbitrary values", () => {
  const { open, events } = browser();
  const capture = open();
  for (const offer of [...CREDIT_PACKS.map(pack => pack.id), "starter"]) {
    for (const gateway of GATEWAY_IDS) {
      capture(offer, gateway);
      const properties = events.at(-1)!.properties;
      assert.equal(properties.offer, offer);
      assert.equal(properties.purchase_type, offer === "starter" ? "subscription" : "credits");
      assert.equal(properties.gateway, gateway);
    }
  }
  capture("credit-123456", "unknown");
  const properties = events.at(-1)!.properties;
  assert.equal(properties.offer, undefined);
  assert.equal(properties.purchase_type, undefined);
  assert.equal(properties.gateway, undefined);
});
