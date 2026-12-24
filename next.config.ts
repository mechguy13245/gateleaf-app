import type { NextConfig } from "next";

const config: NextConfig = {
  devIndicators: false,
  poweredByHeader: false,
  serverExternalPackages: [
    "@aws-sdk/client-bedrock-runtime",
    "@anthropic-ai/sdk",
    "@napi-rs/canvas",
    "pdfjs-dist",
    "sharp",
  ],
  outputFileTracingIncludes: {
    "/api/analyze": [
      "src/lib/ai/decode.mjs",
      "node_modules/pdfjs-dist/legacy/build/**/*.mjs",
      "node_modules/pdfjs-dist/standard_fonts/**/*",
      "node_modules/pdfjs-dist/cmaps/**/*",
      "node_modules/@napi-rs/canvas/**/*",
      "node_modules/@napi-rs/canvas-*/**/*",
      "node_modules/sharp/**/*",
      "node_modules/@img/**/*",
      "node_modules/detect-libc/**/*",
      "node_modules/semver/**/*",
      "node_modules/@emnapi/runtime/**/*",
      "node_modules/tslib/**/*",
    ],
  },
  outputFileTracingExcludes: {
    "/*": [".env*", "tests/**/*", "evals/**/*"],
  },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "Referrer-Policy", value: "no-referrer" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
          {
            key: "Content-Security-Policy",
            value:
              "base-uri 'self'; object-src 'none'; frame-ancestors 'none'; form-action 'self'; img-src 'self' data: blob:; connect-src 'self' https://us.i.posthog.com https://api.razorpay.com https://checkout.razorpay.com ws://127.0.0.1:* ws://localhost:*;",
          },
        ],
      },
    ];
  },
};
export default config;
