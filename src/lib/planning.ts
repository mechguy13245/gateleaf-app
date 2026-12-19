import { z } from "zod";

export const planningPromptSchema = z.string().trim().min(3).max(6_000);

// An empty value means the traveler has not answered. Flexible or unsure is a
// real answer only after the traveler supplies or deliberately chooses it.
const contextChoice = z.string().trim().max(240).default("");
export const planningContextSchema = z.strictObject({
  timing: contextChoice,
  duration: contextChoice,
  party: contextChoice,
  departure: contextChoice,
  interests: contextChoice,
  budget: contextChoice,
  pace: contextChoice,
});
export type PlanningContext = z.infer<typeof planningContextSchema>;
export const planningBriefSchema = z.strictObject({
  context: planningContextSchema,
});
export type PlanningBrief = z.infer<typeof planningBriefSchema>;

export function missingPlanningContext(
  context?: Partial<PlanningContext> | null,
) {
  return (["timing", "duration", "party"] as const).filter(
    (key) => !context?.[key]?.trim(),
  );
}

// Planning text is rendered as plain text. It never supplies evidence fields,
// document references, booking identifiers or model-generated action URLs.
const text = (max: number) =>
  z
    .string()
    .trim()
    .min(1)
    .max(max)
    .refine(
      (value) =>
        !/(?:[a-z][a-z0-9+.-]*:\/\/|www\.|\]\s*\(|\b(?:mailto|javascript|data):)/i.test(
          value,
        ),
      "Use plain planning text without links.",
    );

export const planningPlanSchema = z
  .strictObject({
    title: text(120),
    summary: text(1_200),
    assumptions: z.array(text(240)).max(6),
    days: z
      .array(
        z.strictObject({
          day: z.number().int().min(1).max(21),
          place: text(120),
          activity: text(500),
        }),
      )
      .min(1)
      .max(21),
    questions: z.array(text(240)).max(2),
  })
  .refine(
    (plan) => plan.days.every((day, index) => day.day === index + 1),
    "Number the suggested days consecutively from 1.",
  );

export type PlanningPlan = z.infer<typeof planningPlanSchema>;

export const planningRequestSchema = z.strictObject({
  prompt: planningPromptSchema,
  previousPlan: planningPlanSchema.optional(),
  mode: z.enum(["brief", "plan"]).optional(),
  context: planningContextSchema.optional(),
});
