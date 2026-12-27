"use client";
import { useEffect, useState } from "react";
import { useAuth } from "@clerk/nextjs";
import Link from "next/link";
import { HARBOR_MEMBERSHIP_MONTHLY_CENTS } from "../../lib/harbor-membership";

export default function MembershipTestControls() {
  const { isLoaded, isSignedIn } = useAuth();
  const [available, setAvailable] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  useEffect(() => {
    fetch("/api/harbor-membership", { cache: "no-store" })
      .then(r => r.json()).then(data => setAvailable(data.testCheckoutAvailable === true))
      .catch(() => setAvailable(false));
  }, []);
  async function act(action: "start" | "manage") {
    if (busy) return;
    setBusy(true); setMessage("");
    try {
      const res = await fetch("/api/harbor-membership", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action, acceptMonthlyCharge: accepted }),
      });
      const data = await res.json();
      if (!res.ok || typeof data.url !== "string") throw new Error(data.error || "Membership checkout unavailable.");
      window.location.assign(data.url);
    } catch (e) { setMessage(e instanceof Error ? e.message : "Membership checkout unavailable."); }
    finally { setBusy(false); }
  }
  if (!available) return <p className="rounded-xl bg-slate-900 p-4 text-stone-300">Membership billing is being prepared. No membership charge is active.</p>;
  if (!isLoaded) return <p>Checking account…</p>;
  if (!isSignedIn) return <Link href="/sign-in" className="block rounded-xl border border-cyan-300/30 p-3 text-cyan-200">Sign in to test membership</Link>;
  return <div className="space-y-4 rounded-xl border border-cyan-300/25 bg-slate-900 p-4">
    <p className="font-semibold text-cyan-200">Development test mode — no real charges or membership access</p>
    <label className="flex items-start gap-3 text-sm">
      <input type="checkbox" checked={accepted} onChange={e => setAccepted(e.target.checked)} className="mt-1 h-5 w-5 shrink-0" />
      <span>I agree to a simulated recurring ${HARBOR_MEMBERSHIP_MONTHLY_CENTS / 100} USD monthly subscription until canceled. I can manage or cancel it through the test billing portal.</span>
    </label>
    <button type="button" disabled={!accepted || busy} onClick={() => act("start")} className="w-full rounded-xl bg-amber-300 p-3 font-bold text-slate-950 disabled:opacity-50">Start test checkout</button>
    <button type="button" disabled={busy} onClick={() => act("manage")} className="w-full rounded-xl border border-cyan-300/40 p-3 font-semibold text-cyan-200 disabled:opacity-50">Manage test membership</button>
    {message && <p role="status" className="break-words text-sm text-amber-100">{message}</p>}
  </div>;
}
