"use client";

import type { CheckoutLaunch } from "../../types";

type RazorpayOptions = {
  key: string;
  subscription_id: string;
  name: string;
  prefill?: { email: string };
  handler: () => void;
  modal: { ondismiss: () => void };
};

type RazorpayWindow = Window & {
  Razorpay?: new (options: RazorpayOptions) => { open(): void };
};

let sdk: Promise<NonNullable<RazorpayWindow["Razorpay"]>> | undefined;

function loadRazorpay() {
  const checkoutWindow = window as RazorpayWindow;
  if (checkoutWindow.Razorpay) return Promise.resolve(checkoutWindow.Razorpay);
  sdk ??= new Promise<NonNullable<RazorpayWindow["Razorpay"]>>((resolve, reject) => {
    const script = document.createElement("script");
    const failed = () => {
      script.remove();
      reject(new Error("Razorpay Checkout could not load."));
    };
    const timer = window.setTimeout(failed, 12_000);
    script.src = "https://checkout.razorpay.com/v1/checkout.js";
    script.onload = () => {
      window.clearTimeout(timer);
      if (checkoutWindow.Razorpay) resolve(checkoutWindow.Razorpay);
      else failed();
    };
    script.onerror = () => {
      window.clearTimeout(timer);
      failed();
    };
    document.head.append(script);
  }).catch((error: unknown) => {
    sdk = undefined;
    throw error;
  });
  return sdk;
}

export async function openRazorpayCheckout({ url, razorpay }: CheckoutLaunch) {
  if (!razorpay) return;
  const returnUrl = new URL(url, window.location.origin);
  if (returnUrl.origin !== window.location.origin) throw new Error("Invalid checkout return URL.");
  const Razorpay = await loadRazorpay();
  return new Promise<boolean>((resolve) => {
    new Razorpay({
      key: razorpay.keyId,
      subscription_id: razorpay.subscriptionId,
      name: razorpay.appName,
      ...(razorpay.email ? { prefill: { email: razorpay.email } } : {}),
      // The callback only navigates. The server verifies the stored subscription's invoice.
      handler: () => { window.location.assign(returnUrl.href); resolve(true); },
      modal: { ondismiss: () => resolve(false) },
    }).open();
  });
}
