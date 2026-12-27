import Link from "next/link";
import { HARBOR_MEMBERSHIP_MONTHLY_CENTS } from "../../lib/harbor-membership";
import MembershipTestControls from "./test-controls";

export default function MembershipPage() {
  return (
    <main className="min-h-screen bg-slate-950 px-4 py-12 text-stone-100 sm:px-8">
      <section className="mx-auto max-w-xl space-y-6 rounded-3xl border border-amber-300/25 p-6 sm:p-10">
        <Link href="/" className="text-sm text-cyan-200">⚓ Return to Harbor</Link>
        <h1 className="font-serif text-4xl font-bold text-amber-200">Harbor Membership</h1>
        <p className="text-3xl font-bold">${HARBOR_MEMBERSHIP_MONTHLY_CENTS / 100}<span className="text-base font-normal text-stone-300"> / month</span></p>
        <p>One membership covers both buying and selling as a registered member. Guest browsing and guest purchases do not require a membership.</p>
        <p>The monthly membership is separate from selling fees. It supports the Harbor and its future adventures, puzzles and rewards.</p>
        <Link href="/harbor-fees" className="inline-block text-cyan-200 underline">View the complete Harbor fee schedule and tax information</Link>
        <MembershipTestControls />
      </section>
    </main>
  );
}
