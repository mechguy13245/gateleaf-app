import { UnavailablePlan } from "./view";

// Unknown, stopped and expired links look the same, so a visitor cannot tell
// whether a plan ever existed behind a token.
export default function SharedPlanNotFound() {
  return <UnavailablePlan />;
}
