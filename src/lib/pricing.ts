export const plans = [
  { name: "Starter", monthlyPrice: 99 },
  { name: "Business", monthlyPrice: 499 },
  { name: "Enterprise", monthlyPrice: 999 },
] as const;

export const pilotFeatures = [
  "Compare flight and hotel dates",
  "Prepare a Schedule of Stay",
  "Track each traveler’s paperwork",
  "Keep a record of submitted copies",
] as const;
