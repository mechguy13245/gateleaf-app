import { redirect } from "next/navigation";

// Preserve existing links without initiating checkout on a page visit.
export default async function Start({ searchParams }: { searchParams: Promise<{ plan?: string }> }) {
  const { plan } = await searchParams;
  redirect(typeof plan === "string" ? "/billing?plan=" + encodeURIComponent(plan) : "/billing");
}
