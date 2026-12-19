import { defineConfig } from "@playwright/test";
import { tmpdir } from "node:os";
import { join } from "node:path";
export default defineConfig({
  testDir: "./tests/e2e",
  timeout: 45000,
  expect: { timeout: 7000 },
  workers: 1,
  reporter: "line",
  use: {
    baseURL: "http://127.0.0.1:3027",
    screenshot: "only-on-failure",
    trace: "off",
  },
  webServer: {
    command: "node node_modules/next/dist/bin/next start -H 127.0.0.1 -p 3027",
    env: {
      GATELEAF_DATA_DIR: join(tmpdir(), "gateleaf-check-" + process.pid),
      GATELEAF_ORIGIN: "http://127.0.0.1:3027",
    },
    url: "http://127.0.0.1:3027",
    timeout: 30000,
    reuseExistingServer: false,
  },
});
