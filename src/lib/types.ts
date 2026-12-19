import { z } from "zod";
import { planningContextSchema, planningPlanSchema } from "./planning";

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
        // Which stay a hotel field belongs to when one source lists several.
        stay: z.number().int().min(1).max(30).optional(),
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
  textPages: z.array(z.number().int().min(1).max(12)).max(12).optional(),
});
export type Source = z.infer<typeof sourceSchema>;
export const factsSchema = z.partialRecord(
  z.enum(fieldKeys),
  z.string().max(2000),
);
export type Facts = z.infer<typeof factsSchema>;
export const stayKeys = ["checkIn", "checkOut", "hotel", "contact"] as const;
export type StayKey = (typeof stayKeys)[number];
export const staySchema = z.object({
  checkIn: line,
  checkOut: line,
  hotel: line,
  contact: line,
  origins: z.partialRecord(z.enum(stayKeys), line),
});
export type Stay = z.infer<typeof staySchema>;
export const personSchema = z.object({
  id,
  name: line,
  scopeConfirmed: z.boolean().optional(),
  // Optional since 20 Dec 2026. The state or union territory the traveler
  // lives in decides their Japan visa office (see jurisdiction.ts), and the
  // answers below replace the single route statement (see eligibility.ts).
  residence: z.string().max(40).optional(),
  eligibility: z
    .object({
      passport: z.boolean().optional(),
      adult: z.boolean().optional(),
      tourism: z.boolean().optional(),
      selfFunded: z.boolean().optional(),
      guarantor: z.boolean().optional(),
    })
    .optional(),
  taxReturn: z.enum(["yes", "no", "unknown"]).optional(),
  student: z.boolean().optional(),
  explanation: z.boolean().optional(),
  withDependent: z.boolean().optional(),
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
const requestSchema = z.object({
  filingId: z.string().max(100),
  request: z.string().max(2000).optional(),
  deadline: line.optional(),
  cutoff: z.string().max(80).optional(),
});
export type RequestRecord = z.infer<typeof requestSchema>;
const replyContextSchema = z.object({
  filingId: z.string().max(100),
  signature: z.string().max(100),
  completedAt: line.optional(),
});
export const sharedSections = ["plan", "flights", "stays", "days"] as const;
export type SharedSection = (typeof sharedSections)[number];
export const draftField =
  /^(?:schedule-(?:date|activity|contact|accommodation)-[0-9]{1,2}|filing-response)$/;
export const tripSchema = z.object({
  // Suggestions remain separate from confirmed facts and source evidence.
  planning: z
    .object({
      prompt: z.string().max(6000),
      refinement: z.string().max(2000).optional(),
      plan: planningPlanSchema.optional(),
      generatedFrom: z.string().max(6000).optional(),
      context: planningContextSchema.optional(),
      briefFrom: z.string().max(6000).optional(),
      collecting: z.boolean().optional(),
    })
    .optional(),
  intake: z
    .object({
      notes: z.string().max(16000),
      reviewRequested: z.boolean(),
    })
    .optional(),
  // Only an unfinished editor is resumed across sessions. Other visits start
  // at the highest-priority next action.
  editing: z.string().regex(draftField).optional(),
  id,
  title: line,
  version: z.number().int().nonnegative(),
  sources: z.array(sourceSchema).max(35),
  facts: factsSchema,
  activityReview: z
    .array(z.object({ date: line, hotel: line }))
    .max(100)
    .optional(),
  hotelExceptions: z
    .array(z.object({ date: line, booked: line, actual: line }))
    .max(100)
    .optional(),
  additionalStays: z.array(staySchema).max(29).optional(),
  origins: z.partialRecord(z.enum(fieldKeys), line),
  days: z.array(daySchema).max(100),
  people: z.array(personSchema).min(1).max(5),
  filings: z.array(filingSchema).max(30),
  lastPrint: z.array(daySchema).max(100),
  reviewed: z.boolean(),
  // Older workspaces stored one trip-wide request. Scoped records are
  // created on the first request edit, without changing submitted copies.
  requests: z.array(requestSchema).max(31).optional(),
  requestHistory: z
    .array(
      requestSchema.extend({
        recordedAt: line,
        completedAt: line.optional(),
        text: z.string().max(6000),
        done: z.boolean(),
      }),
    )
    .max(100)
    .optional(),
  otherReplies: z
    .array(
      replyContextSchema.extend({
        text: z.string().max(6000),
        done: z.boolean(),
      }),
    )
    .max(30)
    .optional(),
  responseContext: replyContextSchema.optional(),
  response: z.string().max(6000),
  requestDone: z.boolean(),
  scopeConfirmed: z.boolean(),
  // GL-041: when a companion copied the organizer's shared details, and a
  // fingerprint of each copied section, to show later organizer changes.
  sharedCopy: z
    .object({
      copiedAt: line,
      sections: z.partialRecord(z.enum(sharedSections), z.string().max(40)),
    })
    .optional(),
});
export type Trip = z.infer<typeof tripSchema>;

export type Member = { username: string; done: boolean; owner: boolean };
// GL-041: the only organizer details an invited traveler receives. Built on
// the server from an explicit whitelist; never documents, excerpts, people,
// checklists, filings, notes, planning prompts or source references.
export type SharedStay = Pick<
  Stay,
  "checkIn" | "checkOut" | "hotel" | "contact"
>;
export type SharedPlan = {
  title: string;
  days: { day: number; place: string; activity: string; base?: string }[];
  transport?: string;
  tips?: string[];
};
export type SharedTrip = {
  from: string;
  title: string;
  plan?: SharedPlan;
  flights: Partial<Record<"departure" | "arrival" | "returnDate", string>>;
  stays: SharedStay[];
  days: Day[];
};
// GL-042: why a saved trip is kept until its date.
export type RetentionBasis = "trip" | "save" | "undated" | "longest" | "chosen";
export type Workspace = {
  user: { username: string; provider?: "google" } | null;
  googleSignIn?: boolean;
  trips: Trip[];
  members: Record<string, Member[]>;
  expires?: Record<string, number>;
  retention?: Record<string, RetentionBasis>;
  // Organizer trips: whether trip details are shared with the group.
  // Companion trips: whether the organizer currently shares them.
  sharing?: Record<string, boolean>;
  shared?: Record<string, SharedTrip>;
};
export type Action =
  | {
      action: "register" | "login";
      username: string;
      password: string;
      offerRecovery?: boolean;
    }
  | { action: "logout" }
  | { action: "recoveryCode"; password: string }
  | { action: "reset"; username: string; code: string; password: string }
  | { action: "erase"; password: string }
  | { action: "erase"; confirmation: "DELETE" }
  | { action: "save"; trip: Trip }
  | { action: "extend"; tripId: string; previous: number; expires: number }
  | {
      action: "delete" | "invite" | "revoke" | "leave";
      tripId: string;
      version?: number;
    }
  | { action: "previewInvite"; token: string }
  | { action: "accept"; token: string }
  | { action: "status"; tripId: string; done: boolean }
  | { action: "sharing"; tripId: string; shared: boolean };
export type Invitation = { title: string; organizer: string; shares: boolean };
export type Reply = Workspace & {
  token?: string;
  recoveryCode?: string;
  invitation?: Invitation;
};
