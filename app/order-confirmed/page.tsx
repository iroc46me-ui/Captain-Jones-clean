"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import ShippingDestination from "../components/ShippingDestination";
import type { ShippingDestination as Destination } from "../../lib/harbor-shipping";

type Order = {
  title: string;
  slug: string;
  price: string;
  itemPrice?: string | null;
  shippingPrice?: string | null;
  seller: string;
  orderId: string;
  status: string;
  orderedAt: string;
  testMode: boolean;
  shippingStatus: string | null;
  shippingTerms: string | null;
  shippingDestination: Destination | null;
  deliveredAt: string | null;
  deliveryVerifiedAt: string | null;
  inspectionEndsAt: string | null;
  buyerReportedProblemAt: string | null;
  paymentReviewRequired?: boolean;
  priorProblemReviewed?: boolean;
  buyerProblemDetails: string | null;
  canReportProblem: boolean;
};
const ORDERS_KEY = "davey-jones-orders";
const LAST_ORDER_KEY = "davey-jones-last-order";
function OrderConfirmedContent() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get("session_id");

  const [order, setOrder] = useState<Order | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isProcessing, setIsProcessing] = useState(false);
  const [paymentConfirmed, setPaymentConfirmed] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  const [reporting, setReporting] = useState(false);
  const [reportStatus, setReportStatus] = useState("");
  const [problemDetails, setProblemDetails] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    setOrder(null);
    setIsLoading(true);
    setIsProcessing(false);
    setPaymentConfirmed(false);
    setErrorMessage("");
    setReportStatus("");
    setProblemDetails("");

    async function loadOrder() {
      if (!sessionId) {
        setErrorMessage("No checkout session was provided.");
        setIsLoading(false);
        return;
      }
      try {
        for (let attempt = 0; attempt <= 10; attempt++) {
          if (controller.signal.aborted) return;
          const response = await fetch(
            `/api/checkout-session?session_id=${encodeURIComponent(sessionId)}`,
            { cache: "no-store", signal: controller.signal }
          );
          const data = await response.json();
          if (controller.signal.aborted) return;
          if (!response.ok || !data.ok || !data.order) {
            throw new Error(data.error || "Unable to load your order.");
          }
          setPaymentConfirmed(data.paymentConfirmed === true);
          if (data.orderRecorded === true) {
            const confirmedOrder = data.order as Order;
            setOrder(confirmedOrder);
            setIsProcessing(false);

            // Browser history is a convenience, not proof of order ownership.
            try {
              const rawOrders = JSON.parse(localStorage.getItem(ORDERS_KEY) || "[]");
              const existingOrders: Order[] = Array.isArray(rawOrders) ? rawOrders : [];
              if (data.paymentConfirmed === true) {
                const browserReceipt = {
                  title: confirmedOrder.title, slug: confirmedOrder.slug,
                  price: confirmedOrder.price, seller: confirmedOrder.seller,
                  orderId: confirmedOrder.orderId, status: confirmedOrder.status,
                  orderedAt: confirmedOrder.orderedAt,
                };
                localStorage.setItem(ORDERS_KEY, JSON.stringify([
                  browserReceipt,
                  ...existingOrders.filter((entry) => entry?.orderId !== confirmedOrder.orderId),
                ]));
                localStorage.setItem(LAST_ORDER_KEY, JSON.stringify(browserReceipt));
              }
              // The persistent receipt cookie now provides access. Remove the
              // original temporary cancellation credential from this tab.
              const mappingKey = `djjt-guest-reservation-${sessionId}`;
              const reservationId = sessionStorage.getItem(mappingKey);
              if (reservationId) {
                sessionStorage.removeItem(`djjt-guest-checkout-${reservationId}`);
                sessionStorage.removeItem(mappingKey);
              }
            } catch {
              // Storage being unavailable must not hide a verified order.
            }
            return;
          }
          setIsProcessing(true);
          setIsLoading(false);
          if (attempt < 10) {
            await new Promise<void>((resolve) => setTimeout(resolve, 2000));
          }
        }
        if (!controller.signal.aborted) {
          setErrorMessage("Order recording is taking longer than expected. Keep your Stripe receipt and contact Harbor support if the order does not appear.");
        }
      } catch (error) {
        if (!controller.signal.aborted) {
          setErrorMessage(error instanceof Error ? error.message : "Unable to load your order.");
        }
      } finally {
        if (!controller.signal.aborted) {
          setIsLoading(false);
          setIsProcessing(false);
        }
      }
    }

    void loadOrder();
    return () => controller.abort();
  }, [sessionId]);

  async function reportProblem() {
    if (!sessionId || !order?.canReportProblem || reporting || problemDetails.trim().length < 10 || problemDetails.length > 1000) return;
    setReporting(true);
    setReportStatus("");
    try {
      const response = await fetch("/api/checkout-session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ sessionId, details: problemDetails.trim() }),
        cache: "no-store",
      });
      const data = await response.json();
      if (!response.ok || !data.ok) {
        throw new Error(data.error || "Unable to record the problem.");
      }
      setOrder((current) => current?.orderId === sessionId
        ? { ...current, canReportProblem: false, buyerReportedProblemAt: data.buyerReportedProblemAt, buyerProblemDetails: data.buyerProblemDetails }
        : current);
      setProblemDetails("");
      setReportStatus("Your problem has been recorded.");
    } catch (error) {
      setReportStatus(error instanceof Error ? error.message : "Unable to record the problem.");
    } finally {
      setReporting(false);
    }
  }

  return (
    <main className="flex min-h-screen items-center justify-center bg-[#071116] px-6 py-10 text-stone-100">
      <section className="w-full max-w-3xl rounded-[2rem] border border-amber-300/30 bg-gradient-to-b from-[#10242c] to-[#071116] p-8 text-center shadow-2xl sm:p-12">
        <div className="mx-auto flex h-20 w-20 items-center justify-center rounded-full border border-amber-300/40 bg-amber-300/10 text-4xl">
          ⚓
        </div>

        <p className="mt-7 text-xs font-semibold uppercase tracking-[0.28em] text-cyan-300">
          Davey Jones Junk-N-Treasure
        </p>

        <h1 className="mt-3 font-serif text-4xl font-semibold text-amber-200 sm:text-5xl">
          {isLoading
  ? "Confirming Treasure"
  : isProcessing
    ? paymentConfirmed ? "Payment Received" : "Awaiting Payment Confirmation"
    : order
      ? paymentConfirmed ? "Treasure Claimed" : "Order Details"
      : "Confirmation Unavailable"}
        </h1>

        {isLoading ? (
          <p className="mt-5 text-stone-400">
            Confirming your Stripe payment...
          </p>
        ) : isProcessing ? (
  <p className="mt-5 text-stone-300">
    {paymentConfirmed
      ? "Your payment was confirmed. We are still recording your order."
      : "We are waiting for payment confirmation."}
    {" "}Please keep your Stripe receipt for reference.
  </p>
) : order ? (
          <>
            <p className="mt-5 text-xl font-semibold">
              {order.title}
            </p>

            <p className="mt-2 text-3xl font-black text-amber-200">
              {order.price}
            </p>
            {order.itemPrice != null && order.shippingPrice != null && <p className="mt-2 text-sm text-stone-300">Item {order.itemPrice} · Agreed shipping {order.shippingPrice}</p>}

            <p className="mt-4 break-all text-stone-400">
              Order number: {order.orderId}
            </p>

            <p className="mt-1 text-stone-400">
              Seller: {order.seller}
            </p>

            <p className={`mt-3 text-sm ${paymentConfirmed ? "text-emerald-300" : "text-stone-300"}`}>
              {paymentConfirmed ? "✓ Marketplace payment confirmed" : order.status}
            </p>

            {order.shippingDestination ? (
              <div className="mt-5 rounded-xl border border-cyan-300/25 p-4 text-left">
                <p className="mb-2 font-semibold text-cyan-200">Original shipping destination</p>
                <ShippingDestination destination={order.shippingDestination} />
                <p className="mt-2 text-xs text-stone-400">The seller ships to this recorded address. For an error, report a problem; do not agree to an off-site change.</p>
              </div>
            ) : order.shippingStatus === "DESTINATION_REVIEW" || order.shippingStatus === "AWAITING_SHIPMENT" ? (
              <p className="mt-4 text-sm text-amber-200">Shipping destination needs Harbor review. Contact Harbor through this order before shipment.</p>
            ) : null}

            {order.deliveryVerifiedAt && order.deliveredAt && order.inspectionEndsAt ? (
              <div className="mt-6 rounded-xl border border-cyan-300/25 p-4 text-left text-sm">
                <p className="font-semibold text-cyan-200">Carrier delivery verified</p>
                <p className="mt-2">Delivered: {new Date(order.deliveredAt).toLocaleString()}</p>
                <p className="mt-1">Inspection period ends: {new Date(order.inspectionEndsAt).toLocaleString()}</p>
                <p className="mt-2 text-stone-400">Report any problem during inspection. Delivery verification does not guarantee condition or imply a refund.</p>
              </div>
            ) : order.shippingStatus === "SHIPPED" || order.shippingStatus === "DELIVERED" ? (
              <p className="mt-4 text-sm text-stone-300">Awaiting Harbor delivery verification. Inspection has not started.</p>
            ) : order.shippingStatus === "AWAITING_SHIPMENT" && order.shippingDestination ? (
              <p className="mt-4 text-sm text-stone-300">Awaiting shipment.</p>
            ) : null}

            {order.paymentReviewRequired && <p className="mt-4 text-sm text-amber-200">Payment review recorded. Contact Harbor for further information.</p>}
            {!order.buyerReportedProblemAt && order.priorProblemReviewed && <p className="mt-4 text-sm text-stone-300">A previous problem report has been reviewed. Contact Harbor if the problem remains.</p>}
            {order.buyerReportedProblemAt ? (
              <div className="mt-6 rounded-xl border border-amber-300/30 p-4 text-left text-sm text-amber-200">
                <p>A problem has been recorded for this order.</p>
                {order.buyerProblemDetails && (
                  <p className="mt-2 whitespace-pre-wrap break-words text-stone-200">{order.buyerProblemDetails}</p>
                )}
              </div>
            ) : order.canReportProblem ? (
              <div className="mt-6 rounded-xl border border-white/15 p-4">
                <p className="text-sm text-stone-300">
                  If there is a problem with this purchase, record it for Harbor review. This is not a refund or a guarantee.
                </p>
                <label htmlFor="problem-details" className="mt-3 block text-left text-sm font-semibold text-stone-200">
                  Describe the problem (10–1000 characters)
                </label>
                <textarea
                  id="problem-details"
                  rows={4}
                  maxLength={1000}
                  value={problemDetails}
                  onChange={(event) => setProblemDetails(event.target.value)}
                  placeholder="What happened with this order?"
                  className="mt-2 w-full rounded-xl border border-white/20 bg-slate-950/60 p-3 text-sm text-stone-100"
                />
                <button
                  type="button"
                  disabled={reporting || problemDetails.trim().length < 10}
                  onClick={reportProblem}
                  className="mt-3 w-full rounded-full border border-amber-300/50 px-5 py-3 font-semibold text-amber-100 disabled:opacity-60 sm:w-auto"
                >
                  {reporting ? "Recording..." : "Report a Problem"}
                </button>
              </div>
            ) : null}
            {reportStatus && <p role="status" className="mt-3 text-sm text-stone-300">{reportStatus}</p>}
          </>
        ) : (
          <p className="mt-5 text-rose-300">
            {errorMessage || "The completed order could not be loaded."}
          </p>
        )}

        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <a
            href="/captains-locker"
            className="rounded-full bg-amber-300 px-6 py-3 font-bold text-slate-950 transition hover:bg-amber-200"
          >
            Open Captain&apos;s Locker
          </a>

          <a
            href="/captains-locker/orders"
            className="rounded-full border border-cyan-300/30 bg-cyan-300/10 px-6 py-3 font-bold text-cyan-100"
          >
            View Orders
          </a>

          <Link
            href="/treasure-deck"
            className="rounded-full border border-white/20 px-6 py-3 font-bold"
          >
            Continue Shopping
          </Link>
        </div>

        {order?.testMode && (
          <p className="mt-7 text-xs text-stone-500">
            This is a Stripe Sandbox test purchase. No live money was collected.
          </p>
        )}
      </section>
    </main>
  );
}

export default function OrderConfirmedPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#071116] text-stone-300">
          Confirming treasure...
        </main>
      }
    >
      <OrderConfirmedContent />
    </Suspense>
  );
}