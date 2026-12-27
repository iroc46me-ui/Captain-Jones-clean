import type { Metadata } from "next";
import Link from "next/link";
import HarborFeeSchedule from "../components/HarborFeeSchedule";

export const metadata: Metadata = {
  title: "Harbor Fees & Taxes | Davey Jones Junk-N-Treasure",
  description: "Public DJJT membership, seller commissions, shipping and tax information.",
};

export default function HarborFeesPage() {
  return (
    <main className="min-h-screen bg-slate-950 px-4 py-10 text-stone-100 sm:px-8">
      <div className="mx-auto max-w-3xl space-y-8">
        <Link href="/" className="inline-block text-sm font-semibold text-cyan-200">⚓ Return to Harbor</Link>
        <header>
          <h1 className="font-serif text-4xl font-bold text-amber-200 sm:text-5xl">Harbor fees &amp; taxes</h1>
          <p className="mt-3 text-lg text-stone-300">Know the cost before you join, buy or sell.</p>
        </header>
        <HarborFeeSchedule detailed />
      </div>
    </main>
  );
}
