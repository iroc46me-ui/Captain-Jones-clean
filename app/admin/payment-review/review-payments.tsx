"use client";
import { useCallback, useEffect, useState } from "react";
type Action = "refund" | "reconcile" | "clear_buyer_hold" | "record_dispute";
type ReviewRow = {
  id:string; listingTitle:string; amountCents:number; paymentStatus:string; sellerTransferStatus:string;
  shippingStatus:string; reportVersion:string|null; buyerProblemDetails:string|null; refundStatus:string|null;
  reviewCode:string|null; canRefund:boolean; canClear:boolean; canReconcile:boolean; hasRisk:boolean;
  riskEvents:{type:string;status:string|null;at:string}[]|null; reviewCount:number;
};
const labels: Record<Action,string> = {
  refund:"Prepare full test refund",reconcile:"Reconcile test refund",
  clear_buyer_hold:"Review and clear buyer hold",record_dispute:"Record final Stripe dispute outcome",
};
const money = (cents:number) => new Intl.NumberFormat("en-US",{style:"currency",currency:"USD"}).format(cents/100);
export default function ReviewPayments() {
  const [orders,setOrders] = useState<ReviewRow[]>([]);
  const [search,setSearch] = useState("");
  const [enabled,setEnabled] = useState(false);
  const [busy,setBusy] = useState(false);
  const [notice,setNotice] = useState("");
  const [unmatched,setUnmatched] = useState(0);
  const [confirmation,setConfirmation] = useState<{order:ReviewRow;action:Action}|null>(null);
  const [reason,setReason] = useState("");
  const load = useCallback(async (id="") => {
    setBusy(true);setEnabled(false);setConfirmation(null);
    try {
      const r=await fetch("/api/admin/payment-review"+(id?"?orderId="+encodeURIComponent(id):""),{cache:"no-store"});
      const data=await r.json();
      if(!r.ok||!data.ok)throw Error(data.error);
      setOrders(data.orders);setEnabled(data.enabled);setUnmatched(data.unmatchedCount);
    } catch {setOrders([]);setNotice("Could not load payment review.");}
    finally {setBusy(false);}
  },[]);
  useEffect(()=>{void load();},[load]);
  async function submit() {
    if(!confirmation||busy||!enabled||reason.trim().length<10)return;
    const {order,action}=confirmation;
    setBusy(true);setConfirmation(null);
    try {
      const r=await fetch("/api/admin/payment-review",{method:"POST",headers:{"Content-Type":"application/json"},
        body:JSON.stringify({orderId:order.id,action,confirmTest:true,expectedAmountCents:order.amountCents,reportVersion:order.reportVersion,reason})});
      const data=await r.json();
      setNotice(r.ok&&data.ok?"Review result: "+data.status:"Blocked: "+(data.code||data.error||"Review required."));
    } catch {setNotice("Outcome uncertain. Refresh; do not repeat a refund.");}
    finally {await load(search.trim());}
  }
  function prepare(order:ReviewRow,action:Action) {setReason("");setConfirmation({order,action});}
  return <main className="min-h-screen bg-slate-950 p-4 text-slate-100">
    <div className="mx-auto max-w-4xl space-y-5">
      <a href="/admin/seller-transfers" className="text-amber-200 underline">Back to seller transfer review</a>
      <h1 className="font-serif text-3xl font-bold text-amber-200">Payment review</h1>
      <p>Local test mode. Full refunds before transfer only. A dispute outcome never releases funds. Do not share private review notes.</p>
      {!enabled&&<p className="rounded-lg border border-amber-600 p-3 text-amber-200">Test actions disabled.</p>}
      {unmatched>0&&<p className="text-amber-200">{unmatched} risk notifications not linked to an order; review in Stripe.</p>}
      <form className="flex flex-wrap gap-2" onSubmit={e=>{e.preventDefault();void load(search.trim());}}>
        <input aria-label="Exact order ID" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Exact order ID"
          className="min-w-0 flex-1 rounded-lg border border-slate-600 bg-slate-900 p-3"/>
        <button disabled={busy} className="rounded-lg bg-slate-700 px-4 py-3">Search / refresh</button>
      </form>
      {notice&&<p role="status" className="break-words text-amber-200">{notice}</p>}
      {confirmation&&<section className="space-y-3 rounded-xl border border-amber-500 p-4">
        <h2 className="font-semibold">{labels[confirmation.action]} · {money(confirmation.order.amountCents)}</h2>
        <p className="break-all">Order {confirmation.order.id}</p>
        {confirmation.action==="refund"&&<p>This sends the full original test payment back. It cannot be automatically retried.</p>}
        {confirmation.action==="clear_buyer_hold"&&<p>Archives the original buyer report and returns the order to pending review for a separate transfer decision.</p>}
        <label className="block" htmlFor="payment-reason">Review reason (10–1000 characters)</label>
        <textarea id="payment-reason" value={reason} maxLength={1000} onChange={e=>setReason(e.target.value)}
          className="w-full rounded-lg bg-slate-900 p-3 border border-slate-600"/>
        <div className="flex flex-wrap gap-2">
          <button disabled={busy||reason.trim().length<10||!enabled} onClick={()=>void submit()} className="rounded bg-amber-300 px-4 py-3 text-slate-950 disabled:opacity-40">Confirm test action</button>
          <button onClick={()=>setConfirmation(null)} className="rounded border px-4 py-3">Cancel</button>
        </div>
      </section>}
      {orders.map(order=><article key={order.id} className="space-y-2 rounded-xl border border-slate-700 bg-slate-900 p-4">
        <h2 className="break-words font-semibold">{order.listingTitle} · {money(order.amountCents)}</h2>
        <p className="break-all text-sm">{order.id}</p>
        <p>{order.paymentStatus} · {order.sellerTransferStatus} · {order.shippingStatus}</p>
        {order.reportVersion&&<p className="text-amber-200">Buyer report: {order.buyerProblemDetails||"Search exact order to view details."}</p>}
        {order.refundStatus&&<p>Refund: {order.refundStatus} {order.reviewCode||""}</p>}
        {order.hasRisk&&<p className="text-amber-200">Stripe risk recorded; settlement held for manual review.</p>}
        {order.riskEvents?.map((e,i)=><p className="break-words text-sm text-slate-300" key={i}>{e.type} · {e.status||"unknown"} · {e.at}</p>)}
        <p className="text-sm">Recorded administrative reviews: {order.reviewCount}</p>
        <div className="flex flex-wrap gap-2">
          {([["refund",order.canRefund],["clear_buyer_hold",order.canClear&&!!order.buyerProblemDetails],
            ["reconcile",order.canReconcile],["record_dispute",order.hasRisk||search.trim()===order.id]] as [Action,boolean][]).filter(([,show])=>show).map(([action])=>
              <button key={action} disabled={!enabled||busy} onClick={()=>prepare(order,action)}
                className="rounded border border-amber-300 px-4 py-3 disabled:opacity-40">{labels[action]}</button>)}
        </div>
      </article>)}
      {!busy&&orders.length===0&&<p>No matching test orders.</p>}
    </div>
  </main>;
}
