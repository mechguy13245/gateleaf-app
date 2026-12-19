import { z } from "zod";

export const fieldKeys = [
  "departure",
  "arrival",
  "returnDate",
  "checkIn",
  "checkOut",
  "hotel",
  "contact",
  "policyStart",
  "policyEnd",
  "draftArrival",
  "draftReturn",
  "draftHotel",
  "deadline",
  "request",
] as const;
export type FieldKey = (typeof fieldKeys)[number];
const id = z.string().min(1).max(100);
const line = z.string().max(500);
export const daySchema = z.object({
  date: line,
  activity: line,
  contact: line,
  accommodation: line,
});
export type Day = z.infer<typeof daySchema>;
export const extractionSchema = z.object({
  kind: z.enum([
    "flight",
    "hotel",
    "schedule",
    "policy",
    "request",
    "notes",
    "mixed",
  ]),
  fields: z
    .array(
      z.object({
        key: z.enum(fieldKeys),
        value: z.string().max(2000),
        evidence: line,
        page: z.number().int().min(1).max(12),
      }),
    )
    .max(80),
  days: z.array(daySchema).max(100),
  warnings: z.array(line).max(20),
});
export type Extraction = z.infer<typeof extractionSchema>;
export const sourceSchema = extractionSchema.extend({
  id,
  name: line,
  addedAt: line,
});
export type Source = z.infer<typeof sourceSchema>;
export const factsSchema = z.partialRecord(
  z.enum(fieldKeys),
  z.string().max(2000),
);
export type Facts = z.infer<typeof factsSchema>;
export const personSchema = z.object({
  id,
  name: line,
  previousPassport: z.enum(["yes", "no", "unknown"]),
  checked: z.array(line).max(100),
});
export type Person = z.infer<typeof personSchema>;
export const filingSchema = z.object({
  id,
  personId: id,
  name: line,
  submittedAt: line,
  days: z.array(daySchema).max(100),
  note: line,
});
export type Filing = z.infer<typeof filingSchema>;
export const tripSchema = z.object({
  id,
  title: line,
  version: z.number().int().nonnegative(),
  sources: z.array(sourceSchema).max(35),
  facts: factsSchema,
  origins: z.partialRecord(z.enum(fieldKeys), line),
  days: z.array(daySchema).max(100),
  people: z.array(personSchema).min(1).max(5),
  filings: z.array(filingSchema).max(30),
  lastPrint: z.array(daySchema).max(100),
  reviewed: z.boolean(),
  response: z.string().max(6000),
  requestDone: z.boolean(),
  scopeConfirmed: z.boolean(),
});
export type Trip = z.infer<typeof tripSchema>;

export type Member = { username: string; done: boolean; owner: boolean };
export type Workspace = {
  user: { username: string } | null;
  trips: Trip[];
  members: Record<string, Member[]>;
};
export type Action =
  | { action: "register" | "login"; username: string; password: string }
  | { action: "logout" }
  | { action: "erase"; password: string }
  | { action: "save"; trip: Trip }
  | { action: "delete" | "invite" | "revoke"; tripId: string; version?: number }
  | { action: "accept"; token: string }
  | { action: "status"; tripId: string; done: boolean };
export type Reply = Workspace & { token?: string };
