import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";
const port = process.env.GATELEAF_EXTENDED === "1" ? 3031 : 3027;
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
    command: "node node_modules/next/dist/bin/next start -H 127.0.0.1 -p " + port,
    env: {
      GATELEAF_DATA_DIR: join(tmpdir(), "gateleaf-check-" + process.pid),
      GATELEAF_ORIGIN: url,
    },
    url: url,
    timeout: 30000,
    reuseExistingServer: false,
  },
});
