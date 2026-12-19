import { store, storageMode, transaction } from "./db";
import type { Metric } from "../metrics";

function oldestDay() {
  return new Date(Date.now() - 29 * 86_400_000).toISOString().slice(0, 10);
}
export async function count(event: Metric) {
  await transaction(async (db) => {
    if (storageMode() === "sqlite") {
      await db.exec(`CREATE TABLE IF NOT EXISTS metrics(
        day TEXT NOT NULL,event TEXT NOT NULL,n INTEGER NOT NULL,
        PRIMARY KEY(day,event)
      ) STRICT`);
    }
    await db
      .prepare(
        `INSERT INTO metrics VALUES(?,?,1)
      ON CONFLICT(day,event) DO UPDATE SET n=metrics.n+1`,
      )
      .run(new Date().toISOString().slice(0, 10), event);
    await db.prepare("DELETE FROM metrics WHERE day < ?").run(oldestDay());
  });
}
export async function report() {
  const db = store();
  if (
    storageMode() === "sqlite" &&
    !(await db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='metrics'",
      )
      .get())
  )
    return [];
  return db
    .prepare(
      "SELECT day,event,n FROM metrics WHERE day>=? ORDER BY day DESC,event",
    )
    .all(oldestDay());
}
