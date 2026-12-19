import {
  offices,
  outsideIndia,
  regionFor,
  type Office,
  type Region,
} from "./jurisdiction";
import { confirmedFor } from "./rules";
import type { Person, Trip } from "./types";

// The checklist follows the VFS New Delhi "Tourism Visa without guarantor"
// list. These five questions replace the single statement travelers used to
// tick: ordinary Indian passport, adult, tourism, self-funded, no guarantor.
// Each answer is the traveler's own; Gateleaf never decides eligibility.
export type ScopeKey = keyof NonNullable<Person["eligibility"]>;
export const scopeKeys: ScopeKey[] = [
  "passport",
  "adult",
  "tourism",
  "selfFunded",
  "guarantor",
];

// The answer that matches the list. Asking "Is someone in Japan your
// guarantor?" reads more naturally than a double negative, so it expects No.
const fits: Record<ScopeKey, boolean> = {
  passport: true,
  adult: true,
  tourism: true,
  selfFunded: true,
  guarantor: false,
};

export const scopeQuestions: {
  key: ScopeKey;
  ask: (name: string) => string;
  hint: string;
  // Shown when the answer doesn't match the list.
  outside: string;
}[] = [
  {
    key: "passport",
    ask: (name) => "Does " + name + " have an ordinary Indian passport?",
    hint: "Not an official or diplomatic passport.",
    outside:
      "Official and diplomatic passport holders apply directly at the Embassy, not through VFS.",
  },
  {
    key: "adult",
    ask: (name) => "Is " + name + " 18 or older?",
    hint: "This list is for adults.",
    outside:
      "A child applies as a dependent. VFS asks for a parent’s consent and the parent’s tax return or bank statements.",
  },
  {
    key: "tourism",
    ask: (name) => "Is " + name + " going to Japan for a holiday?",
    hint: "Sightseeing or a holiday. Business, study, medical trips and visiting family or friends have other lists.",
    outside:
      "Business, study, medical trips and visits to family or friends use a different VFS list.",
  },
  {
    key: "selfFunded",
    ask: (name) => "Is " + name + " paying for the trip from their own money?",
    hint: "Their own income or savings.",
    outside:
      "If a parent or spouse is paying, VFS asks for their consent and their tax return or bank statements too. If anyone else is paying, ask VFS what to bring.",
  },
  {
    key: "guarantor",
    ask: (name) =>
      "Is someone in Japan inviting " + name + " or acting as guarantor?",
    hint: "Most tourists don’t have one.",
    outside:
      "With a guarantor or someone inviting you in Japan, the paperwork is different, for example a letter of guarantee.",
  },
];

export type ScopeStatus =
  // Confirmed with the earlier single statement, before the state question.
  | { kind: "legacy" }
  | { kind: "residence" }
  | { kind: "abroad" }
  | { kind: "check"; region: Region }
  | { kind: "elsewhere"; region: Region; office: Office }
  | { kind: "questions"; region: Region; next: ScopeKey }
  | { kind: "outside"; region: Region; keys: ScopeKey[] }
  | { kind: "supported"; region: Region };

export function scopeStatus(trip: Trip, person: Person): ScopeStatus {
  const { residence, eligibility = {} } = person;
  if (!residence)
    return confirmedFor(trip, person)
      ? { kind: "legacy" }
      : { kind: "residence" };
  if (residence === outsideIndia) return { kind: "abroad" };
  const region = regionFor(residence);
  if (!region) return { kind: "residence" };
  if (region.office === "check") return { kind: "check", region };
  if (region.office !== "new-delhi")
    return { kind: "elsewhere", region, office: offices[region.office] };
  const keys = scopeKeys.filter(
    (key) => eligibility[key] !== undefined && eligibility[key] !== fits[key],
  );
  if (keys.length) return { kind: "outside", region, keys };
  const next = scopeKeys.find((key) => eligibility[key] === undefined);
  return next
    ? { kind: "questions", region, next }
    : { kind: "supported", region };
}

// Record an answer and keep the stored confirmation in step with it. Every
// partial answer is an explicit "not yet", so an older trip-wide confirmation
// can no longer stand in for this traveler.
export function answerScope(
  trip: Trip,
  person: Person,
  change: Pick<Partial<Person>, "residence" | "eligibility">,
): Partial<Person> {
  const next = { ...person, ...change };
  return {
    ...change,
    scopeConfirmed: scopeStatus(trip, next).kind === "supported",
  };
}

// Out-of-route statuses show official links instead of a checklist.
export function routedElsewhere(status: ScopeStatus) {
  return ["abroad", "check", "elsewhere", "outside"].includes(status.kind);
}

export function answered(person: Person, key: ScopeKey) {
  return person.eligibility?.[key];
}
