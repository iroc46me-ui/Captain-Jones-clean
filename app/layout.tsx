import type { Metadata } from "next";
import Link from "next/link";
import { ClerkProvider } from "@clerk/nextjs";
import "./globals.css";
import HarborNotifications from "./components/HarborNotifications";

export const metadata: Metadata = {
  title: "Davey Jones Junk N Treasure | Harbor Alpha",
  description:
    "A cinematic lower-fee discovery marketplace for useful junk, rare finds, antiques, prospecting gear, collectibles, oddities, RV finds, and hidden treasure.",
  openGraph: {
    title: "Davey Jones Junk N Treasure",
    description: "Where forgotten things find new shores.",
    type: "website",
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <ClerkProvider>
      <html lang="en">
        <body>
          {children}
          <div className="border-t border-white/10 bg-slate-950 px-4 py-5 text-center text-sm">
            <Link href="/harbor-fees" className="text-cyan-200 underline">Harbor fees &amp; taxes</Link>
          </div>
          <HarborNotifications />
        </body>
      </html>
    </ClerkProvider>
  );
}