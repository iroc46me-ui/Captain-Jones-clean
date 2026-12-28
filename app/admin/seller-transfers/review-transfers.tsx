"use client";
import { useCallback, useEffect, useState } from "react";

type TransferRow = {
  id: string; listingTitle: string; sellerName: string; sellerAmountCents: number;
  sellerTransferStatus: string; inspectionEndsAt: string | null; reviewCode: string | null;
  canRelease: boolean; canReconcile: boolean;
};
const money = (cents: number) => new Intl.NumberFormat("en-US", { style: "currency", currency: "USD" }).format(cents / 100);
export default function ReviewTransfers() {
  const [orders, setOrders] = useState<TransferRow[]>([]);
  const [search, setSearch] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");
  const [confirmation, setConfirmation] = useState<{ order: TransferRow; action: "release" | "reconcile" } | null>(null);
  const load = useCallback(async (id = "") => {
    setBusy(true); setEnabled(false); setConfirmation(null);
    try {
      const r = await fetch("/api/admin/seller-transfers" + (id ? "?orderId=" + encodeURIComponent(id) : ""), { cache: "no-store" });
      const data = await r.json();
      if (!r.ok || !data.ok) throw new Error(data.error || "Review unavailable.");
      setOrders(data.orders); setEnabled(data.enabled);
    } catch { setOrders([]); setNotice("Could not load transfer review."); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { void load(); }, [load]);
  async function submit() {
    if (!confirmation || busy || !enabled) return;
    const { order, action } = confirmation;
    setBusy(true); setConfirmation(null);
    try {
      const r = await fetch("/api/admin/seller-transfers", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id, action, confirmTest: true, expectedAmountCents: order.sellerAmountCents }) });
      const data = await r.json();
      setNotice(r.ok && data.ok ? "Test transfer recorded. This is not a bank payout." :
        "Transfer blocked or needs review. " + (data.code || data.error || ""));
    } catch { setNotice("Outcome uncertain. Refresh review; do not retry a transfer."); }
    finally { await load(search.trim()); }
  }
  return <main className="min-h-screen bg-slate-950 px-4 py-6 text-slate-100">
    <div className="mx-auto max-w-4xl space-y-5">
      <a href="/admin/order-delivery" className="text-amber-200 underline">Back to delivery review</a>
      <h1 className="font-serif text-3xl font-bold text-amber-200">Seller transfer review</h1>
      <a href="/admin/payment-review" className="text-amber-200 underline">Refunds, disputes and holds (test only)</a>
      <a href="/admin/financial-overview" className="text-amber-200 underline">Financial overview (test only)</a>
      <p>Local Stripe test mode only. Transfers are not bank payouts. No automatic retry or live release.</p>
      {!enabled && <p className="rounded-lg border border-amber-600 p-3 text-amber-200">Test actions disabled.</p>}
      <form className="flex flex-wrap gap-2" onSubmit={e => { e.preventDefault(); void load(search.trim()); }}>
        <input aria-label="Exact order ID" placeholder="Exact order ID" value={search} onChange={e => setSearch(e.target.value)}
          className="min-w-0 flex-1 rounded-lg border border-slate-600 bg-slate-900 p-3" />
        <button type="submit" disabled={busy} className="rounded-lg bg-slate-700 px-4 py-3 disabled:opacity-50">Search / refresh</button>
      </form>
      {notice && <p role="status" className="break-words text-amber-200">{notice}</p>}
      {confirmation && <div className="rounded-xl border border-amber-500 p-4 space-y-3">
        <p>Confirm {confirmation.action === "release" ? "one Stripe test transfer of" : "read-only Stripe reconciliation for"} {money(confirmation.order.sellerAmountCents)} for order <span className="break-all">{confirmation.order.id}</span>.</p>
        <div className="flex flex-wrap gap-2">
          <button disabled={busy} onClick={() => void submit()} className="rounded bg-amber-300 px-4 py-3 font-semibold text-slate-950">Confirm test action</button>
          <button onClick={() => setConfirmation(null)} className="rounded border px-4 py-3">Cancel</button>
        </div>
      </div>}
      {orders.map(order => <article key={order.id} className="space-y-2 rounded-xl border border-slate-700 bg-slate-900 p-4">
        <h2 className="break-words font-semibold">{order.listingTitle}</h2>
        <p className="break-all text-sm text-slate-300">{order.id}</p>
        <p className="break-words">{order.sellerName} Â· {money(order.sellerAmountCents)}</p>
        <p>{order.sellerTransferStatus}{order.reviewCode ? " Â· " + order.reviewCode : ""}</p>
        <p className="text-sm">Inspection ends: {order.inspectionEndsAt ? new Date(order.inspectionEndsAt).toISOString() : "Not recorded"}</p>
        <div className="flex flex-wrap gap-2">
          {order.canRelease && <button disabled={!enabled || busy} onClick={() => setConfirmation({ order, action: "release" })}
            className="rounded bg-amber-300 px-4 py-3 text-slate-950 disabled:opacity-40">Prepare test transfer</button>}
          {order.canReconcile && <button disabled={!enabled || busy} onClick={() => setConfirmation({ order, action: "reconcile" })}
            className="rounded border border-cyan-300 px-4 py-3 disabled:opacity-40">Reconcile test transfer</button>}
        </div>
      </article>)}
      {!busy && orders.length === 0 && <p>No matching test orders.</p>}
    </div>
  </main>;
}
