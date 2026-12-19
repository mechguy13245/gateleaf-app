import { recoveryKey } from "./draft-recovery";

// GL-044: Instagram, Facebook, WhatsApp and similar in-app browsers often
// block or break popups, so Google sign-in uses a full-page redirect there.
const inAppBrowsers: [string, RegExp][] = [
  ["Instagram", /Instagram/i],
  ["Facebook", /FBAN|FBAV|FB_IAB|FBIOS|FB4A/],
  ["WhatsApp", /WhatsApp/i],
  ["LINE", /\bLine\/\d/],
  ["Snapchat", /Snapchat/i],
  ["LinkedIn", /LinkedInApp/i],
  ["WeChat", /MicroMessenger/i],
  ["X", /\bTwitter/i],
  ["TikTok", /musical_ly|BytedanceWebview|TikTok/i],
];
export function inAppBrowser(userAgent: string): string | null {
  for (const [name, pattern] of inAppBrowsers)
    if (pattern.test(userAgent)) return name;
  // Android WebView marks embedded browsers with "; wv)".
  return /; wv\)/.test(userAgent) ? "this app" : null;
}

// A same-tab redirect leaves the page, so remember why this tab started
// Google sign-in. Only this flow's own return can use it, for ten minutes.
// The invitation code is the one the visitor opened in this tab.
export const googleReturnKey = "gateleaf.google-return.v1";
const lifetime = 10 * 60_000;
export type GoogleReturn = {
  flow: string;
  expires: number;
  context: "signin" | "save" | "join" | "account" | "erase";
  invite?: string;
};
type Storage = Pick<globalThis.Storage, "getItem" | "setItem" | "removeItem">;

export function rememberGoogleReturn(
  storage: Storage,
  value: Omit<GoogleReturn, "expires">,
  now = Date.now(),
) {
  storage.setItem(
    googleReturnKey,
    JSON.stringify({ ...value, expires: now + lifetime }),
  );
}

export function takeGoogleReturn(
  storage: Storage,
  flow: string | null,
  now = Date.now(),
): GoogleReturn | undefined {
  try {
    const value = JSON.parse(storage.getItem(googleReturnKey) ?? "null");
    if (
      !flow ||
      !value ||
      value.flow !== flow ||
      typeof value.expires !== "number" ||
      value.expires <= now ||
      !["signin", "save", "join", "account", "erase"].includes(value.context)
    )
      return undefined;
    storage.removeItem(googleReturnKey);
    return {
      flow,
      expires: value.expires,
      context: value.context,
      ...(typeof value.invite === "string" &&
      /^[\w-]{1,128}$/.test(value.invite)
        ? { invite: value.invite }
        : {}),
    };
  } catch {
    return undefined;
  } finally {
    // Never leave a stale or mismatched marker behind for a later visit.
    if (flow) storage.removeItem(googleReturnKey);
  }
}

// After this tab's own redirect completes, the guest's eligible planning and
// note draft (GL-020) moves to the account that just signed in. A draft that
// already belongs to another account is never moved (GL-021).
export function adoptGuestDraft(storage: Storage, username: string) {
  try {
    const value = JSON.parse(storage.getItem(recoveryKey) ?? "null");
    if (value && typeof value === "object" && value.owner === null)
      storage.setItem(
        recoveryKey,
        JSON.stringify({ ...value, owner: username }),
      );
  } catch {
    /* An unreadable draft is discarded by normal recovery. */
  }
}
