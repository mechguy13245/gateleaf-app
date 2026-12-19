import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomBytes, randomUUID } from "node:crypto";
import { test } from "node:test";
import {
  authenticate,
  currentUser,
  issueRecoveryCode,
  rememberGoogleFlow,
  resetPassword,
  signInGoogle,
} from "../src/lib/server/auth";
import { acquireAnalysis, releaseAnalysis } from "../src/lib/server/admission";
import { closeStorage, digest, store, StoreError } from "../src/lib/server/db";
import { eraseAccount, mutate, workspace } from "../src/lib/server/trips";
import { newTrip } from "../src/lib/trip";

const enabled = process.env.GATELEAF_HOSTED_TEST === "1";

async function worker(
  input: object,
  overrides: Partial<NodeJS.ProcessEnv> = {},
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const child = spawn(
      process.execPath,
      ["--import", "tsx", "tests/helpers/hosted-storage-worker.ts"],
      {
        env: { ...process.env, ...overrides },
        stdio: ["pipe", "pipe", "pipe"],
        timeout: 45_000,
      },
    );
    let output = "";
    child.stdout.on("data", (chunk) => {
      output += chunk;
    });
    child.stderr.resume();
    child.once("error", () =>
      reject(new Error("Hosted test worker unavailable")),
    );
    child.once("close", (code) => {
      let result: Record<string, unknown>;
      try {
        result = JSON.parse(output);
      } catch {
        reject(new Error("Hosted test worker returned no result"));
        return;
      }
      if (code)
        reject(
          new Error("Hosted test worker failed: " + (result.code ?? code)),
        );
      else resolve(result);
    });
    child.stdin.end(JSON.stringify(input));
  });
}

test(
  "hosted storage persists across processes and serializes saves, recovery, Google flows and analysis admission",
  { skip: !enabled, timeout: 180_000 },
  async () => {
    assert.ok(
      process.env.GATELEAF_DATABASE_URL && process.env.GATELEAF_ENCRYPTION_KEY,
    );
    const origin =
      process.env.GATELEAF_ORIGIN || "https://gateleaf-test.example";
    process.env.GATELEAF_ORIGIN = origin;
    const request = (cookie = "") =>
      new Request(origin + "/api/workspace", { headers: { cookie } });
    const accounts = new Set<string>();
    const admissionAccounts = Array.from({ length: 7 }, () => randomUUID());
    const flows = new Set<string>();
    const leases = new Set<string>();
    try {
      const username = "pg-" + randomUUID();
      const password = randomBytes(24).toString("hex");
      const alice = await authenticate(request(), {
        action: "register",
        username,
        password,
      });
      accounts.add(alice.user.id);
      const cookie = alice.cookie.split(";")[0];
      const trip = newTrip("Synthetic hosted persistence");
      const initial = await mutate(alice.user, { action: "save", trip });
      assert.equal(initial.trips[0].version, 1);
      const base = { operation: "workspace", cookie, username };
      assert.deepEqual(await worker(base), {
        status: 200,
        signedIn: true,
        tripCount: 1,
        version: 1,
        title: trip.title,
      });
      assert.equal(
        (
          await worker(base, {
            GATELEAF_ENCRYPTION_KEY: randomBytes(32).toString("base64"),
          })
        ).status,
        500,
      );
      assert.equal((await worker(base)).version, 1);
      const updates = await Promise.all(
        ["First writer", "Second writer"].map((title) =>
          worker({
            ...base,
            action: { action: "save", trip: { ...initial.trips[0], title } },
          }),
        ),
      );
      assert.deepEqual(
        updates.map((result) => result.status).sort(),
        [200, 409],
      );
      const persisted = await workspace(alice.user);
      assert.equal(persisted.trips[0].version, 2);
      const ciphertext = await store()
        .prepare("SELECT data FROM trips WHERE account=? AND id=?")
        .get(alice.user.id, trip.id);
      assert.ok(!String(ciphertext?.data).includes(persisted.trips[0].title));

      const recovery = await issueRecoveryCode(alice.user.id);
      const replacement = randomBytes(24).toString("hex");
      await resetPassword({ username, password: replacement, code: recovery });
      assert.equal(await currentUser(request(cookie)), null);
      assert.equal((await worker(base)).signedIn, false);
      await assert.rejects(
        resetPassword({ username, password, code: recovery }),
        StoreError,
      );
      const recovered = await authenticate(request(), {
        action: "login",
        username,
        password: replacement,
      });
      assert.equal((await workspace(recovered.user)).trips[0].version, 2);

      const flow = randomBytes(32).toString("base64url");
      flows.add(flow);
      await rememberGoogleFlow(flow, Date.now() + 60_000);
      const consumed = await Promise.all([
        worker({ operation: "consume", flow }),
        worker({ operation: "consume", flow }),
      ]);
      assert.deepEqual(consumed.map((result) => result.consumed).sort(), [
        false,
        true,
      ]);

      const issuer = "https://hosted-test.example",
        subject = randomUUID();
      const google = await signInGoogle(request(), issuer, subject);
      accounts.add(google.user.id);
      const race = randomBytes(32).toString("base64url");
      flows.add(race);
      await rememberGoogleFlow(race, Date.now() + 60_000, "complete");
      const [cancelled, completed] = await Promise.all([
        worker({ operation: "cancel", flow: race }),
        worker({ operation: "complete", flow: race, issuer, subject }),
      ]);
      assert.ok(
        (cancelled.cancelled === true && completed.status === 400) ||
          (cancelled.cancelled === false && completed.completed === true),
      );

      const admitted = await Promise.all([
        worker({ operation: "admit", account: admissionAccounts[0] }),
        worker({ operation: "admit", account: admissionAccounts[0] }),
      ]);
      assert.equal(
        admitted.filter((result) => result.status === 429).length,
        1,
      );
      for (const result of admitted)
        if (typeof result.lease === "string") leases.add(result.lease);
      for (const account of admissionAccounts.slice(1, 5))
        leases.add(await acquireAnalysis(account));
      assert.equal(
        (await worker({ operation: "admit", account: admissionAccounts[5] }))
          .status,
        429,
      );
      const [lease] = leases;
      await releaseAnalysis(lease);
      leases.delete(lease);
      leases.add(await acquireAnalysis(admissionAccounts[5]));
      for (const active of leases) await releaseAnalysis(active);
      leases.clear();
      const last = admissionAccounts[6];
      await store()
        .prepare("INSERT INTO limits (bucket,attempts,expires) VALUES (?,40,?)")
        .run(
          "analysis-hour/" + digest("analysis-user", last),
          Date.now() + 60_000,
        );
      assert.equal(
        (await worker({ operation: "admit", account: last })).status,
        429,
      );
      await store()
        .prepare("UPDATE limits SET expires=0 WHERE bucket=?")
        .run("analysis-hour/" + digest("analysis-user", last));
      const expiredLease = await acquireAnalysis(last);
      leases.add(expiredLease);
      await store()
        .prepare("UPDATE limits SET expires=0 WHERE bucket=?")
        .run(expiredLease);
      const replacementLease = await acquireAnalysis(last);
      leases.add(replacementLease);
      await releaseAnalysis(expiredLease);
      leases.delete(expiredLease);
      assert.equal(
        (await worker({ operation: "admit", account: last })).status,
        429,
      );
      await closeStorage();
      assert.equal((await workspace(recovered.user)).trips[0].version, 2);
    } finally {
      for (const lease of leases) await releaseAnalysis(lease);
      for (const id of accounts)
        await eraseAccount({ id, username: "synthetic" });
      for (const account of admissionAccounts) {
        await store()
          .prepare("DELETE FROM limits WHERE bucket=? OR bucket LIKE ?")
          .run(
            "analysis-hour/" + digest("analysis-user", account),
            "analysis-active/" + digest("analysis-user", account) + "/%",
          );
      }
      for (const flow of flows)
        for (const phase of ["callback", "complete", "cancelled", "finished"])
          await store()
            .prepare("DELETE FROM limits WHERE bucket=?")
            .run(digest("google-flow/" + phase, flow));
      await closeStorage();
    }
  },
);
