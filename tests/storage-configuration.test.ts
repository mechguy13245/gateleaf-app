import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { postgresConnectionOptions } from "../src/lib/server/postgres-config";

test("Postgres URL query parameters cannot replace the chosen host or weaken TLS verification", () => {
  for (const query of [
    "ssl=0",
    "ssl=no-verify",
    "sslmode=disable",
    "sslmode=no-verify",
    "host=localhost",
    "host=/tmp&ssl=0",
  ]) {
    const options = postgresConnectionOptions(
      "postgresql://gateleaf_app:synthetic@db.example:6543/postgres?" + query,
      "test-ca",
    );
    assert.equal(options.connectionString, undefined);
    assert.equal(options.host, "db.example");
    assert.equal(options.port, 6543);
    assert.deepEqual(options.ssl, { rejectUnauthorized: true, ca: "test-ca" });
  }
  const local = postgresConnectionOptions(
    "postgresql://gateleaf_app:synthetic@127.0.0.1/postgres?host=db.example&ssl=0",
  );
  assert.equal(local.host, "127.0.0.1");
  assert.equal(local.ssl, false);
  const encoded = postgresConnectionOptions(
    "postgresql://gateleaf_app:p%40ss%3Aword@db.example/data%2Dbase",
  );
  assert.equal(encoded.password, "p@ss:word");
  assert.equal(encoded.database, "data-base");
});

test("Vercel never falls back to an ephemeral SQLite database or auto-generated key", () => {
  const root = mkdtempSync(join(tmpdir(), "gateleaf-hosted-config-"));
  const directory = join(root, "must-not-exist");
  try {
    for (const url of ["", "postgresql://gateleaf_app@db.invalid/app"]) {
      const result = spawnSync(
        process.execPath,
        [
          "--import",
          "tsx",
          "--input-type=module",
          "-e",
          `
        import { database } from './src/lib/server/db.ts';
        try { database(); process.exitCode = 1; }
        catch { console.log('closed'); }
      `,
        ],
        {
          encoding: "utf8",
          env: {
            ...process.env,
            VERCEL: "1",
            GATELEAF_DATA_DIR: directory,
            GATELEAF_DATABASE_URL: url,
            GATELEAF_ENCRYPTION_KEY: "",
          },
        },
      );
      assert.equal(result.status, 0);
      assert.equal(result.stdout.trim(), "closed");
      assert.equal(existsSync(directory), false);
    }
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
});
