import { database, transaction } from "./db";
import type { Metric } from "../metrics";

export function count(event: Metric) {
  transaction((db) => {
    db.exec(`CREATE TABLE IF NOT EXISTS metrics(
      day TEXT NOT NULL,event TEXT NOT NULL,n INTEGER NOT NULL,
      PRIMARY KEY(day,event)
    ) STRICT`);
    db.prepare(
      `INSERT INTO metrics VALUES(date('now'),?,1)
      ON CONFLICT(day,event) DO UPDATE SET n=n+1`,
    ).run(event);
    db.exec("DELETE FROM metrics WHERE day < date('now','-29 days')");
  });
}
export function report() {
  const db = database();
  if (
    !db
      .prepare(
        "SELECT 1 FROM sqlite_master WHERE type='table' AND name='metrics'",
      )
      .get()
  )
    return [];
  return db
    .prepare(
      "SELECT day,event,n FROM metrics WHERE day>=date('now','-29 days') ORDER BY day DESC,event",
    )
    .all();
}
