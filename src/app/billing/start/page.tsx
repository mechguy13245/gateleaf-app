import { redirect } from "next/navigation";
import { isCreditOffer } from "@/lib/payments/types";
import { CREDIT_PACKS } from "@/lib/payments/catalog";
import { CheckoutStart } from "../../../lib/payments/checkout-start";

export const metadata = {
  title: "Checkout · Gateleaf",
  robots: { index: false, follow: false },
};
export default async function Checkout({
  searchParams,
}: {
  searchParams: Promise<{ plan?: string | string[]; resuming?: string }>;
}) {
  const { plan, resuming } = await searchParams;
  const selected = typeof plan === "string" ? plan : "";
  const creditPack = CREDIT_PACKS.find((pack) => pack.id === selected);
  if (!creditPack && isCreditOffer(selected)) redirect(`/billing?plan=${CREDIT_PACKS[0].id}`);
  return (
    <CheckoutStart
      key={selected}
      selected={selected}
      resuming={resuming === "1"}
      login="/#signin"
      confirm={Boolean(creditPack)}
    />
  );
}
