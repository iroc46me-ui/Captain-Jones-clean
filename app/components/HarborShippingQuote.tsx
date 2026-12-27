"use client";
import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { quoteMoney, parseShippingCents, validShippingZip, SHIPPING_QUOTE_HOURS } from "../../lib/harbor-shipping-quotes";

type Quote = { id: string; itemCents: number; shippingCents: number; destinationZip: string; expiresAt: string; state: "OFFERED" | "ACCEPTED" | "EXPIRED" | "STALE" };
type Data = { role: "SELLER" | "BUYER"; listingSlug: string; listingPriceCents: number; eligible: boolean; reserved: boolean; quote: Quote | null };

export default function HarborShippingQuote({ inquiryId }: { inquiryId: string }) {
  const [data, setData] = useState<Data | null>(null);
  const [amount, setAmount] = useState("");
  const [zip, setZip] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  const refresh = useCallback(async () => {
    const r = await fetch("/api/harbor-shipping-quotes?inquiryId=" + encodeURIComponent(inquiryId), { cache: "no-store" });
    if (!r.ok) throw Error("Quote information unavailable.");
    const json = await r.json();
    setData(json.shipping);
  }, [inquiryId]);
  useEffect(() => {
    let live = true;
    async function load() { try { if (live && document.visibilityState !== "hidden") await refresh(); } catch { /* next poll retries */ } }
    void load();
    const timer = window.setInterval(load, 12000);
    return () => { live = false; window.clearInterval(timer); };
  }, [refresh]);

  async function change(action: "offer" | "accept") {
    if (busy || !data) return;
    setBusy(true); setMessage("");
    try {
      const response = await fetch("/api/harbor-shipping-quotes", {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify(action === "offer" ? { inquiryId, action, amount, destinationZip: zip } : { inquiryId, action, quoteId: data.quote?.id }),
      });
      const json = await response.json();
      if (!response.ok) throw Error(json.error || "Quote could not be saved.");
      setMessage(action === "offer" ? "Shipping quote sent." : "Shipping quote accepted.");
      await refresh();
    } catch (e) { setMessage(e instanceof Error ? e.message : "Quote unavailable."); }
    finally { setBusy(false); }
  }
  if (!data || (!data.eligible && !data.quote)) return null;
  const quote = data.quote;
  const offerAllowed = data.eligible && !data.reserved && quote?.state !== "ACCEPTED";
  return (
    <section className="mb-6 space-y-4 rounded-2xl border border-amber-300/30 bg-slate-950/80 p-4 sm:p-6">
      <h2 className="font-serif text-2xl font-bold text-amber-200">Shipping agreement</h2>
      <p className="text-sm leading-6 text-stone-300">Discuss shipping here. Use the destination ZIP for the quote; do not share a street address or pay outside Harbor. The seller handles packaging, carrier and tracking.</p>
      {quote && <div className="space-y-2 rounded-xl border border-white/10 p-4">
        <p className="font-semibold text-cyan-100">{quote.state === "OFFERED" ? "Awaiting buyer acceptance" : quote.state === "ACCEPTED" ? "Accepted — not paid" : quote.state === "EXPIRED" ? "Quote expired" : "Listing changed — new quote required"}</p>
        <dl className="space-y-1 text-sm">
          <div className="flex flex-wrap justify-between gap-2"><dt>Item</dt><dd>{quoteMoney(quote.itemCents)}</dd></div>
          <div className="flex flex-wrap justify-between gap-2"><dt>Shipping to ZIP {quote.destinationZip}</dt><dd>{quoteMoney(quote.shippingCents)}</dd></div>
          <div className="flex flex-wrap justify-between gap-2 border-t border-white/10 pt-2 font-semibold"><dt>Subtotal before applicable tax</dt><dd>{quoteMoney(quote.itemCents + quote.shippingCents)}</dd></div>
        </dl>
        <p className="text-xs text-stone-300">Expires {new Date(quote.expiresAt).toLocaleString()}</p>
      </div>}
      {data.role === "BUYER" && data.eligible && !data.reserved && quote?.state === "OFFERED" && (
        <button type="button" disabled={busy} onClick={() => change("accept")} className="w-full rounded-xl bg-cyan-300 p-3 font-bold text-slate-950 disabled:opacity-50">Accept this shipping quote</button>
      )}
      {data.role === "BUYER" && quote?.state === "ACCEPTED" && <p className="text-sm text-amber-100">Acceptance is not payment or a reservation. Enter a delivery address with the agreed ZIP at checkout.</p>}
      {data.role === "BUYER" && data.eligible && !data.reserved && quote?.state === "ACCEPTED" && (
        <Link href={`/checkout?item=${encodeURIComponent(data.listingSlug)}&quote=${encodeURIComponent(quote.id)}`} className="block rounded-xl bg-amber-300 p-3 text-center font-bold text-slate-950">Review accepted quote and test checkout</Link>
      )}
      {data.role === "SELLER" && offerAllowed && (
        <div className="space-y-3">
          <label className="block text-sm">Destination ZIP
            <input value={zip} onChange={e => setZip(e.target.value)} inputMode="numeric" maxLength={5} className="mt-1 w-full rounded-lg border border-white/20 bg-slate-900 px-3 py-2" />
          </label>
          <label className="block text-sm">Shipping charge (USD)
            <input value={amount} onChange={e => setAmount(e.target.value)} inputMode="decimal" maxLength={10} placeholder="12.50" className="mt-1 w-full rounded-lg border border-white/20 bg-slate-900 px-3 py-2" />
          </label>
          <p className="text-xs text-stone-300">Current item price: {quoteMoney(data.listingPriceCents)}. Quote valid for {SHIPPING_QUOTE_HOURS} hours. An accepted quote cannot be replaced until it expires or the listing changes.</p>
          <button type="button" disabled={busy || !validShippingZip(zip) || parseShippingCents(amount) === null} onClick={() => change("offer")} className="w-full rounded-xl bg-amber-300 p-3 font-bold text-slate-950 disabled:opacity-50">Send shipping quote</button>
        </div>
      )}
      {data.reserved && <p className="text-sm text-stone-300">The listing is reserved for checkout. Shipping quotes cannot be changed.</p>}
      {message && <p role="status" className="text-sm text-amber-200">{message}</p>}
    </section>
  );
}
