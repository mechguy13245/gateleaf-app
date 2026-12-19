import type { Metadata } from "next";
import { headers } from "next/headers";
import { notFound } from "next/navigation";
import { cache } from "react";
import { routeLine, routeStops } from "@/lib/plan-share";
import { readShare, shareOrigin, shareUrl } from "@/lib/server/shares";
import { SharedPlanView } from "./view";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

// One lookup per request for both the metadata and the page. A storage
// failure reads as unavailable rather than exposing an error.
const load = cache(async (token: string) => {
  try {
    return await readShare(token);
  } catch {
    return null;
  }
});

const image = {
  url: "/plan-share/og.jpg",
  width: 1200,
  height: 630,
  alt: "A painted view of Mount Fuji, a red sun and a torii gate on Lake Kawaguchi",
};

// Link previews (WhatsApp, Instagram, X) read these tags; the page itself
// stays out of search results (search-discovery.md).
export async function generateMetadata({
  params,
}: PageProps<"/p/[token]">): Promise<Metadata> {
  const { token } = await params;
  const [share, origin] = await Promise.all([
    load(token),
    headers().then((list) => shareOrigin(list.get("host"))),
  ]);
  const base = origin ? { metadataBase: new URL(origin) } : {};
  const robots = { index: false, follow: false, nocache: true };
  if (!share) {
    const title = "This shared plan isn’t available · Gateleaf";
    const description =
      "The link may have expired or been stopped. Plan your own Japan trip with Gateleaf.";
    return {
      ...base,
      title: { absolute: title },
      description,
      robots,
      openGraph: { type: "website", siteName: "Gateleaf", title, description, images: [image] },
      twitter: { card: "summary_large_image", title, description, images: [image.url] },
    };
  }
  const stops = routeStops(share.plan.days);
  const description = `A ${share.plan.days.length}-day provisional Japan plan${
    stops.length ? `: ${routeLine(stops)}` : ""
  }. Ideas to discuss, nothing booked yet.`;
  return {
    ...base,
    title: { absolute: `${share.plan.title} · Gateleaf` },
    description,
    robots,
    openGraph: {
      type: "website",
      siteName: "Gateleaf",
      locale: "en_IN",
      title: share.plan.title,
      description,
      ...(origin ? { url: shareUrl(origin, token) } : {}),
      images: [image],
    },
    twitter: {
      card: "summary_large_image",
      title: share.plan.title,
      description,
      images: [image.url],
    },
  };
}

export default async function SharedPlanPage({
  params,
}: PageProps<"/p/[token]">) {
  const { token } = await params;
  const share = await load(token);
  if (!share) notFound();
  return <SharedPlanView token={token} plan={share.plan} expires={share.expires} />;
}
