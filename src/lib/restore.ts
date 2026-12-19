import { tripSchema, type Trip } from "./types";
import { uid } from "./trip";

// Read only the trip schema. Never reinstate workspace identity, account
// membership, sharing, pending editors or review approvals from a local file.
export function recoverTrip(json: string): Trip {
  const t = tripSchema.parse(JSON.parse(json));
  const unique = (rows: { id: string }[]) =>
    new Set(rows.map((r) => r.id)).size === rows.length;
  if (
    !t.title.trim() ||
    ![t.people, t.sources, t.filings].every(unique) ||
    t.filings.some((f) => !t.people.some((p) => p.id === f.personId))
  ) {
    throw new Error("Invalid trip records");
  }
  const result: Trip = {
    ...t,
    id: uid(),
    version: 0,
    title: ("Restored · " + t.title.trim()).slice(0, 90),
    editing: undefined,
    reviewed: false,
    hotelExceptions: undefined,
  };
  if (new TextEncoder().encode(JSON.stringify(result)).length > 1024 * 1024)
    throw new Error("Trip too large");
  return result;
}
