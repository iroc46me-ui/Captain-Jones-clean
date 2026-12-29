"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useEffect, useState } from "react";
import { supportedShipping, shippingBlockReason } from "../../lib/harbor-shipping";

import { QUOTED_SHIPPING, validShippingZip, quoteMoney, validQuoteId } from "../../lib/harbor-shipping-quotes";

type CheckoutListing = {
  title: string;
  slug: string;
  price: string;
  seller: string;
  category?: string;
  shipping?: string;
  quoteId?: string;
  itemCents?: number;
  shippingCents?: number;
  destinationZip?: string;
};

function CheckoutContent() {
  const searchParams = useSearchParams();
  const itemSlug = searchParams.get("item");
  const quoteId = searchParams.get("quote");
  const cancelReservation = searchParams.get("cancel_reservation");

    useEffect(() => {
    if (!cancelReservation) return;

    async function cancelCheckoutReservation() {
      try {
        const guestToken = sessionStorage.getItem(
  `djjt-guest-checkout-${cancelReservation}`
);
        const response = await fetch("/api/cancel-checkout", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
  reservationId: cancelReservation,
  guestToken,
}),
        });

        if (!response.ok) {
          setCheckoutStatus(
            "Your checkout cancellation could not be confirmed. " +
            "The treasure may remain reserved until Stripe expires the session."
          );
          return;
        }
sessionStorage.removeItem(
  `djjt-guest-checkout-${cancelReservation}`
);
        setCheckoutStatus(
          "Checkout canceled. Your treasure is available for other buyers."
        );
        sessionStorage.removeItem(
  `djjt-guest-checkout-${cancelReservation}`
);

        if (quoteId) {
          window.location.replace(`/checkout?item=${encodeURIComponent(itemSlug || "")}&quote=${encodeURIComponent(quoteId)}`);
          return;
        }
        window.history.replaceState(
          null,
          "",
          `/checkout?item=${encodeURIComponent(itemSlug || "")}`
        );
      } catch {
        setCheckoutStatus(
          "Unable to confirm cancellation. " +
          "The reservation will remain protected until safely released."
        );
      }
    }

    void cancelCheckoutReservation();
  }, [cancelReservation, itemSlug, quoteId]);

  const [listing, setListing] =
    useState<CheckoutListing | null>(null);

  const [isReady, setIsReady] = useState(false);
  const [isStartingCheckout, setIsStartingCheckout] =
    useState(false);
  const [checkoutStatus, setCheckoutStatus] =
    useState("");

  useEffect(() => {
    async function loadListing() {
      setIsReady(false);
      setListing(null);
      if (!itemSlug) {
        setListing(null);
        setIsReady(true);
        return;
      }

      try {
        if (quoteId !== null) {
          if (!validQuoteId(quoteId) || cancelReservation) return;
          const response = await fetch("/api/harbor-shipping-quotes?quoteId=" + encodeURIComponent(quoteId), { cache: "no-store" });
          const data = await response.json();
          const q = data.quote;
          if (response.ok && q?.id === quoteId && q.slug === itemSlug &&
              typeof q.title === "string" && typeof q.seller === "string" &&
              Number.isSafeInteger(q.itemCents) && q.itemCents > 0 &&
              Number.isSafeInteger(q.shippingCents) && q.shippingCents >= 0 &&
              validShippingZip(q.destinationZip) && q.shipping === QUOTED_SHIPPING && q.category !== "Local Pickup") {
            if (!cancelled) setListing({ title: q.title, slug: q.slug, seller: q.seller, category: q.category,
              price: quoteMoney(q.itemCents), shipping: q.shipping, quoteId: q.id,
              itemCents: q.itemCents, shippingCents: q.shippingCents, destinationZip: q.destinationZip });
          }
          return;
        }
        const response = await fetch(
          "/api/listings?slug=" + encodeURIComponent(itemSlug),
          { cache: "no-store" }
        );

const data = await response.json();

const databaseListing =
  response.ok &&
  data.success &&
  Array.isArray(data.listings)
    ? data.listings.find(
        (item: { slug?: string }) =>
          item.slug === itemSlug
      )
    : null;

if (cancelled) return;
if (databaseListing) {
          setListing({
            title: databaseListing.title,
            slug: databaseListing.slug,
            price: `$${(
              databaseListing.priceCents / 100
            ).toFixed(2)}`,
            seller: databaseListing.seller,
            category:
              databaseListing.category || "Treasure",
            shipping:
              databaseListing.shipping ||
              "Calculated later",
          });
        } else {
          setListing(null);
        }
      } catch {
        if (!cancelled) setListing(null);
      } finally {
        if (!cancelled) setIsReady(true);
      }
    }

    let cancelled = false;
    void loadListing();
    return () => { cancelled = true; };
  }, [itemSlug, quoteId, cancelReservation]);

  const canStart = !!listing && listing.slug === itemSlug && !cancelReservation &&
    (quoteId !== null
      ? listing.quoteId === quoteId && listing.shipping === QUOTED_SHIPPING && listing.category !== "Local Pickup"
      : !listing.quoteId && supportedShipping(listing.shipping, listing.category));

  async function startStripeCheckout() {
    if (!listing || !canStart) return;

    try {
      setIsStartingCheckout(true);
      setCheckoutStatus("");

      const response = await fetch(
        "/api/create-checkout-session",
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
          },
          body: JSON.stringify({
            slug: listing.slug,
            quoteId: listing.quoteId ?? null,
          }),
        }
      );

      const data = await response.json();

      if (!response.ok || !data.url) {
        console.error(
          "Checkout error:",
          data
        );

        setCheckoutStatus(
          data.error ||
            "Unable to start Stripe checkout."
        );

        return;
      }
if (
  typeof data.reservationId === "string" &&
  typeof data.guestCheckoutToken === "string"
) {
  sessionStorage.setItem(
    `djjt-guest-checkout-${data.reservationId}`,
    data.guestCheckoutToken
  );
  if (typeof data.guestSessionId === "string") {
    sessionStorage.setItem(`djjt-guest-reservation-${data.guestSessionId}`, data.reservationId);
  }
}
      window.location.href = data.url;
    } catch (error) {
      console.error(
        "Unable to start checkout:",
        error
      );

      setCheckoutStatus(
        "Unable to start Stripe checkout."
      );
    } finally {
      setIsStartingCheckout(false);
    }
  }

  if (!isReady) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#071116] text-stone-300">
        Preparing Captain&apos;s Checkout...
      </main>
    );
  }

  return (
    <main className="min-h-screen bg-[#071116] text-stone-100">
      <section className="border-b border-amber-400/20 bg-gradient-to-r from-[#071116] via-[#11232b] to-[#071116]">
        <div className="mx-auto max-w-5xl px-6 py-6 sm:px-10 lg:px-16">
          <p className="text-xs font-semibold uppercase tracking-[0.28em] text-cyan-300">
            Davey Jones Junk-N-Treasure
          </p>

          <h1 className="mt-2 font-serif text-4xl font-semibold text-amber-200">
            Captain&apos;s Checkout
          </h1>

          <p className="mt-2 text-stone-300">
            Review your treasure before continuing to
            secure checkout.
          </p>
        </div>
      </section>

      <section className="mx-auto grid max-w-5xl gap-5 px-6 py-7 sm:px-10 lg:grid-cols-[1fr_0.85fr] lg:px-16">
        <div className="rounded-3xl border border-white/10 bg-white/[0.05] p-6">
          <p className="text-sm font-semibold uppercase tracking-[0.22em] text-cyan-300">
            Order Summary
          </p>

          {listing ? (
            <>
              <h2 className="mt-3 font-serif text-3xl text-amber-100">
                {listing.title}
              </h2>

              <div className="mt-5 space-y-3 text-sm">
                <div className="flex justify-between gap-6 border-b border-white/10 pb-3">
                  <span className="text-stone-400">
                    Seller
                  </span>

                  <span className="font-semibold">
                    {listing.seller}
                  </span>
                </div>

                <div className="flex justify-between gap-6 border-b border-white/10 pb-3">
                  <span className="text-stone-400">
                    Category
                  </span>

                  <span className="font-semibold">
                    {listing.category ||
                      "Treasure"}
                  </span>
                </div>

                <div className="flex justify-between gap-6 border-b border-white/10 pb-3">
                  <span className="text-stone-400">
                    Delivery
                  </span>

                  <span className="font-semibold">
                    {listing.shipping ||
                      "Calculated later"}
                  </span>
                </div>
              </div>

              <div className="mt-5 flex items-center justify-between rounded-2xl bg-slate-950/70 px-5 py-4">
                <span className="font-semibold text-stone-300">
                  Item price
                </span>

                <span className="text-3xl font-black text-amber-200">
                  {listing.price}
                </span>
              </div>
              {listing.quoteId && listing.itemCents !== undefined && listing.shippingCents !== undefined && (
                <div className="mt-4 space-y-3 rounded-xl border border-white/10 p-4 text-sm">
                  <div className="flex flex-wrap justify-between gap-2"><span>Agreed shipping</span><strong>{quoteMoney(listing.shippingCents)}</strong></div>
                  <div className="flex flex-wrap justify-between gap-2 border-t border-white/10 pt-3"><span>Subtotal before applicable tax</span><strong>{quoteMoney(listing.itemCents + listing.shippingCents)}</strong></div>
                  <p className="text-amber-100">Enter a US shipping address with ZIP {listing.destinationZip}. A different ZIP requires review before dispatch.</p>
                </div>
              )}
            </>
          ) : (
            <div className="mt-5 rounded-2xl border border-amber-300/20 bg-amber-300/5 p-5">
              <p className="font-semibold text-amber-100">
                {quoteId ? "This accepted shipping quote is unavailable." : "This treasure could not be loaded."}
              </p>

              <p className="mt-2 text-sm leading-6 text-stone-400">
                {quoteId ? "Return to your Harbor conversation for a current accepted quote." : "Return to the Treasure Deck and select the listing again."}
              </p>
            </div>
          )}
        </div>

        <div className="rounded-3xl border border-cyan-300/20 bg-gradient-to-b from-cyan-950/70 to-slate-950 p-6">
          <p className="text-sm font-semibold uppercase tracking-[0.22em] text-cyan-300">
            Secure Checkout
          </p>

          <h2 className="mt-2 font-serif text-2xl">
            Continue to payment
          </h2>

          <p className="mt-4 leading-7 text-stone-400">
            Your selected treasure will be passed to
            Stripe using the listing stored in the
            marketplace database. The seller handles shipping. For supported shipping, Stripe collects your US delivery address before payment; it is shared privately with the seller for fulfillment.
          </p>

          <div className="mt-4 rounded-xl border border-amber-300/20 p-4 text-sm leading-6 text-stone-200">
            <p>Applicable tax and any agreed shipping must be shown separately before live payment. Tax calculation is not yet enabled in this development checkout. The displayed item price is not a final tax-inclusive quote.</p>
            <Link href="/harbor-fees" className="mt-2 inline-block text-cyan-200 underline">View Harbor fees and taxes</Link>
          </div>

          {listing && !canStart && (
            <p className="mt-4 rounded-xl border border-amber-300/30 p-3 text-sm text-amber-100">
              {shippingBlockReason(listing.shipping, listing.category)} Do not send a separate payment outside Harbor.
            </p>
          )}
          <button
            type="button"
            onClick={startStripeCheckout}
            disabled={
              !canStart || isStartingCheckout
            }
            className="mt-6 w-full rounded-full bg-amber-300 px-6 py-3 font-bold text-slate-950 transition hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-40"
          >
            {isStartingCheckout
              ? "Opening Secure Checkout..."
              : "Continue to Secure Checkout"}
          </button>

          {checkoutStatus && (
            <p className="mt-4 text-sm leading-6 text-amber-100">
              {checkoutStatus}
            </p>
          )}

          <div className="mt-6 flex flex-wrap gap-3">
            {itemSlug && (
              <Link
                href={`/listing/${itemSlug}`}
                className="rounded-full border border-cyan-300/30 bg-cyan-300/10 px-5 py-2.5 text-sm font-bold text-cyan-100 transition hover:bg-cyan-300/20"
              >
                Return to Listing
              </Link>
            )}

            <Link
              href="/treasure-deck"
              className="rounded-full border border-white/20 px-5 py-2.5 text-sm font-bold transition hover:bg-white/10"
            >
              Keep Looking
            </Link>
          </div>
        </div>
      </section>
    </main>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense
      fallback={
        <main className="flex min-h-screen items-center justify-center bg-[#071116] text-stone-300">
          Preparing Captain&apos;s Checkout...
        </main>
      }
    >
      <CheckoutContent />
    </Suspense>
  );
}