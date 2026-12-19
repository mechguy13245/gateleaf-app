import type { Metadata, Viewport } from "next";
import "@fontsource-variable/dm-sans";
import "@fontsource-variable/newsreader/standard.css";
import "@fontsource-variable/newsreader/standard-italic.css";
import "./globals.css";

export const metadata: Metadata = {
  title: "Gateleaf — Plan your Japan trip",
  description:
    "Start your Japan trip with an idea, refine a provisional plan, and add travel documents and paperwork when ready.",
  robots: { index: false, follow: false },
};
// Match the browser bar to the app header. Gateleaf has no dark theme yet,
// so keep native controls light too.
export const viewport: Viewport = {
  themeColor: "#fffefa",
  colorScheme: "light",
};
export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
