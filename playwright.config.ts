import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";
// GATELEAF_TEST_PORT lets parallel checkouts run browser suites without
// colliding; the defaults stay 3027 (regular) and 3031 (extended journeys).
const port =
  Number(process.env.GATELEAF_TEST_PORT) ||
  (process.env.GATELEAF_EXTENDED === "1" ? 3031 : 3027);
const url = "http://127.0.0.1:" + port;
export default defineConfig({
  outputDir: "test-results/" + port,
  testIgnore:
    process.env.GATELEAF_EXTENDED === "1"
      ? []
      : ["**/extended-journeys.spec.ts"],
  testDir: "./tests/e2e",
  timeout: 45000,
  expect: { timeout: 7000 },
  workers: 1,
  reporter: "line",
  use: {
    baseURL: url,
    screenshot: "only-on-failure",
    trace: "off",
  },
  webServer: {
    command:
      "node node_modules/next/dist/bin/next start -H 127.0.0.1 -p " + port,
    env: {
      GATELEAF_DATA_DIR: join(tmpdir(), "gateleaf-check-" + process.pid),
      GATELEAF_ORIGIN: url,
      // Next also loads a developer's ignored .env, which may switch Google
      // sign-in on and change the sign-in dialog (GL-043). Specs that need
      // Google mock it (google-auth.spec.ts), so the server flag stays off
      // and local runs match clean checkouts and CI.
      GATELEAF_GOOGLE_ENABLED: "0",
    },
    url: url,
    timeout: 30000,
    reuseExistingServer: false,
  },
});
