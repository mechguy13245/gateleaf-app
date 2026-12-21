import { test } from "node:test";
import assert from "node:assert/strict";
import {
  adoptGuestDraft,
  googleReturnKey,
  inAppBrowser,
  rememberGoogleReturn,
  takeGoogleReturn,
} from "../src/lib/google-return";
import { recoveryKey } from "../src/lib/draft-recovery";

function memory() {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => void values.set(key, value),
    removeItem: (key: string) => void values.delete(key),
  };
}
const flow = "a".repeat(43);

test("in-app browsers that break popups are recognised from their user agent", () => {
  const iphone =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148";
  assert.equal(inAppBrowser(iphone + " Instagram 361.0.0.35.82"), "Instagram");
  assert.equal(
    inAppBrowser(iphone + " [FBAN/FBIOS;FBAV/495.0.0.45.108;]"),
    "Facebook",
  );
  assert.equal(inAppBrowser(iphone + " WhatsApp/2.24.25.80"), "WhatsApp");
  assert.equal(inAppBrowser(iphone + " Safari Line/14.20.0"), "LINE");
  assert.equal(
    inAppBrowser(
      "Mozilla/5.0 (Linux; Android 14; Pixel 8; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/131.0 Mobile Safari/537.36",
    ),
    "this app",
  );
  assert.equal(inAppBrowser(iphone + " Version/18.2 Safari/604.1"), null);
  assert.equal(
    inAppBrowser(
      "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36",
    ),
    null,
  );
});

test("only this tab's own unexpired Google redirect can resume, once", () => {
  const storage = memory();
  const now = Date.parse("2026-12-20T10:00:00Z");
  rememberGoogleReturn(
    storage,
    { flow, context: "join", invite: "synthetic_token-1" },
    now,
  );
  assert.equal(takeGoogleReturn(storage, "b".repeat(43), now), undefined);
  assert.equal(storage.values.has(googleReturnKey), false);

  rememberGoogleReturn(storage, { flow, context: "save" }, now);
  assert.equal(takeGoogleReturn(storage, flow, now + 11 * 60_000), undefined);

  rememberGoogleReturn(
    storage,
    { flow, context: "join", invite: "synthetic_token-1" },
    now,
  );
  assert.deepEqual(takeGoogleReturn(storage, flow, now + 60_000), {
    flow,
    expires: now + 10 * 60_000,
    context: "join",
    invite: "synthetic_token-1",
  });
  assert.equal(takeGoogleReturn(storage, flow, now + 60_000), undefined);

  storage.setItem(
    googleReturnKey,
    JSON.stringify({
      flow,
      expires: now + 60_000,
      context: "join",
      invite: "<script>",
    }),
  );
  assert.deepEqual(takeGoogleReturn(storage, flow, now), {
    flow,
    expires: now + 60_000,
    context: "join",
  });
});

test("a guest draft moves to the new Google account, never another account's draft", () => {
  const storage = memory();
  const draft = { owner: null, expires: 1, section: "Plan", trip: { id: "t" } };
  storage.setItem(recoveryKey, JSON.stringify(draft));
  adoptGuestDraft(storage, "Traveler+Synthetic");
  assert.equal(
    JSON.parse(storage.getItem(recoveryKey)!).owner,
    "Traveler+Synthetic",
  );
  storage.setItem(recoveryKey, JSON.stringify({ ...draft, owner: "other" }));
  adoptGuestDraft(storage, "Traveler+Synthetic");
  assert.equal(JSON.parse(storage.getItem(recoveryKey)!).owner, "other");
});
