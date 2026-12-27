"use client";
import { useEffect, useRef, useState } from "react";

type Application = {
  id: string;
  sellerName: string;
  email: string | null;
  primaryItems: string;
  website: string | null;
  story: string;
  createdAt: string;
};

export default function ReviewApplications() {
  const [applications, setApplications] = useState<Application[]>([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);
  const lock = useRef(false);
  async function load() {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/admin/seller-applications", { cache: "no-store" });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setApplications(data.applications);
    } catch { setError("Could not load applications."); }
    finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);
  async function decide(id: string, action: "approve" | "reject") {
    if (lock.current || !window.confirm(action === "approve" ? "Approve this seller and allow listing publication?" : "Reject this seller application?")) return;
    lock.current = true;
    setBusy(id);
    setError("");
    try {
      const response = await fetch("/api/admin/seller-applications", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id, action }) });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error);
      setApplications(current => current.filter(application => application.id !== id));
    } catch (error) { setError(error instanceof Error ? error.message : "Review failed."); }
    finally { lock.current = false; setBusy(null); }
  }
  return <main className="min-h-screen bg-[#071116] px-4 py-8 text-stone-100 sm:px-8">
    <div className="mx-auto max-w-4xl">
      <a href="/" className="text-cyan-300">← Return to Harbor</a>
      <a href="/admin/order-delivery" className="mt-3 block text-cyan-300">Delivery review →</a>
      <h1 className="mt-4 text-3xl font-bold text-amber-200">Seller applications</h1>
      <p className="mt-2 text-stone-300">Review applications before sellers can publish listings.</p>
      <button disabled={loading || !!busy} onClick={load} className="mt-4 rounded-lg border border-cyan-300/40 px-4 py-2">Refresh</button>
      {error && <p role="alert" className="mt-3 text-rose-300">{error}</p>}
      {loading ? <p className="mt-6">Loading applications...</p> : !error && !applications.length ? <p className="mt-6">No pending applications.</p> : null}
      <div className="mt-6 grid gap-4">
        {applications.map(a => <article key={a.id} className="min-w-0 rounded-xl border border-amber-300/20 bg-slate-900 p-5 break-words">
          <h2 className="text-xl font-bold text-amber-200">{a.sellerName}</h2>
          <p className="mt-2 text-sm">{a.email ?? "No email recorded"} · {new Date(a.createdAt).toLocaleDateString()}</p>
          <p className="mt-3"><strong>Primary items:</strong> {a.primaryItems}</p>
          {a.website && <p className="mt-2"><strong>Website:</strong> {a.website}</p>}
          <p className="mt-3 whitespace-pre-wrap">{a.story}</p>
          <div className="mt-5 flex flex-wrap gap-3">
            <button disabled={!!busy} onClick={() => decide(a.id, "approve")} className="rounded-full bg-amber-300 px-5 py-3 font-bold text-slate-950">Approve</button>
            <button disabled={!!busy} onClick={() => decide(a.id, "reject")} className="rounded-full border border-rose-300/50 px-5 py-3 font-bold text-rose-200">Reject</button>
          </div>
          {busy === a.id && <p role="status" className="mt-2">Saving decision...</p>}
        </article>)}
      </div>
    </div>
  </main>;
}
