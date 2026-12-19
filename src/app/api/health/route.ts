import { purgeExpired } from "@/lib/server/trips";
import { store, storageMode } from "@/lib/server/db";
import { accessSync, constants } from "node:fs";
import { join } from "node:path";
import { homedir } from "node:os";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

let nextCleanup = 0;
export async function GET() {
  const headers = { "Cache-Control": "no-store" };
  try {
    const directory =
      process.env.GATELEAF_DATA_DIR || join(homedir(), ".gateleaf");
    const db = store();
    if (Date.now() >= nextCleanup) {
      await purgeExpired();
      nextCleanup = Date.now() + 5 * 60_000;
    }
    if (storageMode() === "sqlite") {
      accessSync(directory, constants.W_OK);
      accessSync(join(directory, "gateleaf.sqlite"), constants.W_OK);
    }
    if (!(await db.prepare("SELECT 1 FROM key_check WHERE id=1").get()))
      throw Error();
    return Response.json({ status: "ready" }, { headers });
  } catch {
    return Response.json({ status: "unavailable" }, { status: 503, headers });
  }
}
