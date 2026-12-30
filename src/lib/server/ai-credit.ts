import { randomUUID } from "node:crypto";
import { currentUser, type User } from "./auth";
import { billing } from "./billing";
import { StoreError } from "./db";
import type { Operation, Settle } from "./usage-store";

const unavailable = () =>
  new StoreError(
    503,
    "We couldn’t verify your credits. Please check your balance before trying again.",
  );
export async function reserveAI(
  req: Request,
  operation: Operation,
  authenticated?: User,
): Promise<Settle> {
  const user = authenticated ?? (await currentUser(req));
  const expected = req.headers.get("X-Gateleaf-User");
  if (
    expected !== null &&
    expected !== (user ? encodeURIComponent(user.username) : "")
  )
    throw new StoreError(409, "Your account changed. Reload before using AI.");
  if (!user) return async () => {};
  const requestId = req.headers.get("Idempotency-Key") ?? randomUUID();
  if (
    !/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(
      requestId,
    )
  )
    throw new StoreError(400, "Start a new AI request.");
  try {
    const service = await billing();
    const settle = await service.store.reserveCredit({
      userId: user.id,
      live: service.live,
      operation,
      requestId: requestId.toLowerCase(),
    });
    return async (success) => {
      try {
        await settle(success);
      } catch (error) {
        if (success) throw error instanceof StoreError ? error : unavailable();
        // A failed release expires automatically. Preserve the original error.
      }
    };
  } catch (error) {
    throw error instanceof StoreError ? error : unavailable();
  }
}
