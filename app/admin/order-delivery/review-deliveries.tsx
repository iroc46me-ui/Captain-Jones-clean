"use client";

import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import ShippingDestination from "../../components/ShippingDestination";
import type { ShippingDestination as Destination } from "../../../lib/harbor-shipping";

type Delivery = {
  id: string;
  listingTitle: string;
  sellerName: string;
  shippingStatus: string;
  destinationAvailable: boolean;
  shippingCarrier: string | null;
  shippingDestination: Destination | null;
  trackingNumber: string | null;
  shippedAt: string | null;
  buyerReportedProblemAt: string | null;
  sellerTransferStatus: string;
  deliveredAt: string | null;
  deliveryVerifiedAt: string | null;
  inspectionEndsAt: string | null;
  deliveryVerifiedByClerkId: string | null;
  deliveryCarrierEvidence: string | null;
  deliveryDestinationEvidence: string | null;
};

const inputClass = "mt-1 block w-full min-w-0 rounded-lg border border-white/20 bg-slate-950 p-3 text-stone-100";
const buttonClass = "rounded-lg border border-cyan-300/40 px-4 py-2 disabled:opacity-50";

function DeliveryCard({ order, busy, save, openOrder }: {
  order: Delivery;
  busy: boolean;
  openOrder: (id: string) => void;
  save: (order: Delivery, form: FormData) => Promise<void>;
}) {
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void save(order, new FormData(event.currentTarget));
  }
  return <article className="min-w-0 break-words rounded-xl border border-amber-300/25 bg-slate-900 p-4 sm:p-5">
    <h2 className="text-xl font-bold text-amber-200">{order.listingTitle}</h2>
    <p className="mt-1 text-sm">Seller: {order.sellerName}</p>
    <p className="mt-1 break-all text-xs text-stone-400">Order: {order.id}</p>
    {order.trackingNumber && <p className="mt-3 break-words">Tracking: {order.shippingCarrier} — {order.trackingNumber}</p>}
    {order.shippedAt && <p className="mt-1 text-sm">Marked shipped: {new Date(order.shippedAt).toLocaleString()}</p>}
    {(order.buyerReportedProblemAt || order.sellerTransferStatus === "ON_HOLD") &&
      <p className="mt-3 font-semibold text-amber-200">Held for review. Verifying delivery does not remove the hold.</p>}
    {order.deliveryVerifiedAt ? <div className="mt-4 space-y-2 border-t border-white/15 pt-4 text-sm">
      <p className="font-semibold text-emerald-300">Delivery review recorded</p>
      <p>Carrier delivery: {order.deliveredAt ? new Date(order.deliveredAt).toLocaleString() : "Not recorded"}</p>
      <p>Reviewed: {new Date(order.deliveryVerifiedAt).toLocaleString()}</p>
      <p>Inspection ends: {order.inspectionEndsAt ? new Date(order.inspectionEndsAt).toLocaleString() : "Not recorded"}</p>
      <p className="break-all">Reviewer: {order.deliveryVerifiedByClerkId}</p>
      <p>Carrier evidence: {order.deliveryCarrierEvidence}</p>
      <p>Destination evidence: {order.deliveryDestinationEvidence}</p>
    </div> : !order.destinationAvailable ? <p className="mt-4 font-semibold text-amber-200">Original destination missing. Review this order separately; shipment and inspection are blocked.</p> : !order.shippingDestination ? <div className="mt-4">
      <button type="button" disabled={busy} className={buttonClass} onClick={() => openOrder(order.id)}>Open order and original destination</button>
      <p className="mt-2 text-xs text-stone-400">Verification requires an original Checkout destination.</p>
    </div> : <form onSubmit={submit} className="mt-4 space-y-4 border-t border-white/15 pt-4">
      <div className="rounded-lg border border-cyan-300/25 p-3">
        <p className="mb-2 text-sm font-semibold text-cyan-200">Original Checkout destination (private)</p>
        <ShippingDestination destination={order.shippingDestination} />
      </div>
      <label className="block text-sm">Carrier-confirmed delivery time (UTC)
        <input required name="deliveredAt" type="text" maxLength={24} placeholder="2026-12-27T18:00:00Z" className={inputClass} />
      </label>
      <p className="text-xs text-stone-400">Use the carrier's actual delivery timestamp converted to UTC. Do not estimate a missing time.</p>
      <label className="block text-sm">Independent carrier evidence reference
        <input required name="carrierEvidence" minLength={5} maxLength={300} className={inputClass} placeholder="Carrier proof-of-delivery reference" />
      </label>
      <label className="block text-sm">Agreed destination evidence reference
        <input required name="destinationEvidence" minLength={5} maxLength={300} className={inputClass} placeholder="Reference to the original order or Harbor record" />
      </label>
      <p className="text-xs text-stone-400">Record references, not street addresses, access tokens, private links or credentials.</p>
      <label className="flex items-start gap-3 text-sm">
        <input required name="carrierConfirmed" type="checkbox" className="mt-1 shrink-0" />
        <span>I independently checked the carrier's delivered status, tracking number, and actual delivery time for this order.</span>
      </label>
      <label className="flex items-start gap-3 text-sm">
        <input required name="destinationMatched" type="checkbox" className="mt-1 shrink-0" />
        <span>I checked that the proof matches the original agreed shipping destination, using a trustworthy order or Harbor record. Seller claims alone are not sufficient.</span>
      </label>
      <button disabled={busy} type="submit" className="w-full rounded-lg bg-amber-300 px-4 py-3 font-bold text-slate-950 disabled:opacity-50 sm:w-auto">
        {busy ? "Saving..." : "Record verified delivery"}
      </button>
    </form>}
  </article>;
}

export default function ReviewDeliveries() {
  const [orders, setOrders] = useState<Delivery[]>([]);
  const [orderId, setOrderId] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false);

  async function load(id = "") {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/order-delivery" + (id.trim() ? "?orderId=" + encodeURIComponent(id.trim()) : ""), { cache: "no-store" });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Delivery review is unavailable.");
      setOrders(data.orders);
    } catch (error) {
      setOrders([]);
      setError(error instanceof Error ? error.message : "Could not load delivery review.");
    } finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  async function save(order: Delivery, form: FormData) {
    if (lock.current || !window.confirm("Record verified delivery and start the full 72-hour inspection period? This does not release seller funds.")) return;
    lock.current = true;
    setBusy(true);
    setNotice("");
    setError("");
    try {
      const response = await fetch("/api/admin/order-delivery", {
        method: "POST", headers: { "Content-Type": "application/json" }, cache: "no-store",
        body: JSON.stringify({
          orderId: order.id, shippingCarrier: order.shippingCarrier, trackingNumber: order.trackingNumber,
          deliveredAt: form.get("deliveredAt"), carrierEvidence: form.get("carrierEvidence"),
          destinationEvidence: form.get("destinationEvidence"),
          carrierConfirmed: form.get("carrierConfirmed") === "on",
          destinationMatched: form.get("destinationMatched") === "on",
        }),
      });
      const data = await response.json();
      if (!response.ok || !data.ok) throw new Error(data.error || "Review failed.");
      setNotice("Delivery review recorded. No seller payment has been released.");
      setOrderId(order.id);
      await load(order.id);
    } catch (error) {
      setError(error instanceof Error ? error.message : "Could not record delivery review.");
    } finally { lock.current = false; setBusy(false); }
  }
  return <main className="min-h-screen bg-[#071116] px-4 py-8 text-stone-100 sm:px-8">
    <div className="mx-auto max-w-4xl">
      <a href="/admin/seller-applications" className="text-cyan-300">← Seller applications</a>
      <h1 className="mt-4 font-serif text-3xl font-bold text-amber-200">Delivery review</h1>
      <a href="/admin/seller-transfers" className="inline-block mt-2 text-amber-200 underline">Seller transfer review (test only)</a>
      <p className="mt-2 text-sm text-stone-300">Manual carrier verification only. Do not record delivery unless independent carrier proof matches the original destination. No verified evidence means no inspection countdown.</p>
      <form className="mt-5 flex flex-col gap-2 sm:flex-row sm:items-end" onSubmit={event => { event.preventDefault(); setNotice(""); void load(orderId); }}>
        <label className="min-w-0 flex-1 text-sm">Order ID (optional)
          <input value={orderId} onChange={event => setOrderId(event.target.value)} maxLength={128} className={inputClass} />
        </label>
        <button disabled={loading || busy} className={buttonClass}>Find order / Refresh</button>
        <button disabled={loading || busy} type="button" className={buttonClass} onClick={() => { setOrderId(""); setNotice(""); void load(); }}>View queue</button>
      </form>
      {error && <p role="alert" className="mt-4 text-rose-300">{error}</p>}
      {notice && <p role="status" className="mt-4 text-emerald-300">{notice}</p>}
      {loading ? <p className="mt-6">Loading delivery reviews...</p> : !orders.length && !error ? <p className="mt-6">No eligible delivery records found.</p> : null}
      {!loading && orders.length === 100 && <p className="mt-3 text-sm text-stone-400">Showing the first 100 eligible orders. Search by exact order ID for others.</p>}
      {!loading && <div className="mt-6 grid gap-4">{orders.map(order => <DeliveryCard key={order.id} order={order} busy={busy} save={save} openOrder={id => { setOrderId(id); setNotice(""); void load(id); }} />)}</div>}
    </div>
  </main>;
}
