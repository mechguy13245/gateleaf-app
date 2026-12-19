import { backup, DatabaseSync } from "node:sqlite";
import { join, resolve } from "node:path";
import { chmodSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { homedir } from "node:os";
import { database, decrypt } from "../src/lib/server/db";
import { purgeExpired, workspace } from "../src/lib/server/trips";
async function run() {
  if (process.env.GATELEAF_DATABASE_URL || process.env.VERCEL) {
    throw new Error(
      "The SQLite archive command is only for the local storage mode.",
    );
  }
  const [mode, input, output] = process.argv.slice(2);
  if (!input || (mode === "restore" ? !output : mode !== "backup" || output)) {
    throw Error(
      "Specify a new backup directory or a source and new restore directory.",
    );
  }
  const live = process.env.GATELEAF_DATA_DIR || join(homedir(), ".gateleaf");
  const source = mode === "backup" ? live : resolve(input);
  const dest = resolve(mode === "backup" ? input : output);
  const file = join(dest, "gateleaf.sqlite");
  // Resolve the separately managed key before changing the working data directory.
  process.env.GATELEAF_ENCRYPTION_KEY ??= readFileSync(
    join(live, "local.key"),
    "utf8",
  ).trim();
  process.env.GATELEAF_DATA_DIR = dest;
  mkdirSync(dest, { mode: 0o700 }); // Fail closed if the destination already exists.
  try {
    const db = new DatabaseSync(join(source, "gateleaf.sqlite"), {
      readOnly: true,
    });
    try {
      // Inspect the source before normal schema initialization can create
      // missing tables and accidentally turn an empty file into a valid app.
      if (!db.prepare("SELECT check_value FROM key_check WHERE id=1").get())
        throw Error();
      db.prepare("SELECT name, login, salt, verifier FROM users LIMIT 0").all();
      db.prepare(
        "SELECT account,id,version,data,room,expires FROM trips LIMIT 0",
      ).all();
      await backup(db, file);
    } finally {
      db.close();
    }
    chmodSync(file, 0o600);
    const snapshot = database(); // Checks the encryption key before any restore is accepted.
    try {
      if (
        snapshot.prepare("PRAGMA integrity_check").get()?.integrity_check !==
          "ok" ||
        snapshot.prepare("PRAGMA foreign_key_check").get()
      )
        throw Error();
      // A restored database must not reactivate browser sessions, invitation
      // links, stopped plan links or previously consumed password reset codes.
      snapshot.exec(
        "DELETE FROM sessions; DELETE FROM invitations; DELETE FROM recovery; DELETE FROM limits; DELETE FROM plan_shares;",
      );
      await purgeExpired();
      let trips = 0;
      for (const user of snapshot.prepare("SELECT id,name FROM users").all()) {
        const id = String(user.id);
        const username = decrypt("user/" + id, String(user.name));
        trips += (await workspace({ id, username })).trips.length;
      }
      console.log("Verified encrypted " + mode + ". Readable trips:", trips);
    } finally {
      snapshot.close();
    }
  } catch (error) {
    rmSync(dest, { recursive: true, force: true });
    throw error;
  }
}
run().catch(() => {
  console.error(
    "Archive operation failed. Check source, key, integrity and a new destination directory.",
  );
  process.exitCode = 1;
});
