import { z } from "zod";

export const planningPromptSchema = z.string().trim().min(3).max(6_000);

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
});
