
"use client";

import Link from "next/link";
import HarborReputationScore from "../../components/HarborReputationScore";
import { getSellerById } from "../../../lib/sellers";
import { getHarborArtwork } from "../../../lib/harbor-artwork";
import { useParams } from "next/navigation";
import { useEffect, useState, type ReactNode } from "react";

type Listing = {
  id: string;
  sellerId: string;
  slug: string;
  title: string;
  description: string;
  priceCents: number;
  category: string;
  imageUrl?: string | null;
  seller: string;
};

/* DJJT-46: Artwork-first personalized Harbor presentation. */
function TreasureCollection({
  personalized,
  children,
}: {
  personalized: boolean;
  children: ReactNode;
}) {
  if (!personalized) return <>{children}</>;

  return (
    <details className="group mt-6 rounded-2xl border border-amber-300/40 bg-slate-950/80 p-2 open:p-4 sm:open:p-6">
      <summary className="cursor-pointer rounded-xl px-3 py-4 text-center text-lg font-bold text-amber-200 hover:bg-white/10 focus-visible:outline focus-visible:outline-2 focus-visible:outline-amber-300">
        <span className="group-open:hidden">Explore My Treasures</span><span className="hidden group-open:inline">Close Treasure Collection</span>
      </summary>
      {children}
    </details>
  );
}

export default function SellerStorefrontPage() {
  const params = useParams();
  const sellerId = params.sellerId as string;
  const [artworkId, setArtworkId] = useState<string | null>(null);
  const artwork = getHarborArtwork(artworkId ?? "");
  const personalized = Boolean(artwork) ||
    (artworkId === null && sellerId === "daveys-workshop");

  const backgroundImage = artwork
    ? `url("${artwork.image}")`
    : artworkId === "standard"
      ? "none"
      : sellerId === "old-harbor-finds"
        ? "url('/old-harbor-finds-background.png')"
        : sellerId === "daveys-workshop"
          ? "url('/daveys-workshop-background.png')"
          : "none";

  const [listings, setListings] = useState<Listing[]>([]);
  const [sellerName, setSellerName] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [paging, setPaging] = useState({ sellerId: "", page: 1 });
  const page = paging.sellerId === sellerId ? paging.page : 1;
  const [displayedPage, setDisplayedPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  useEffect(() => {
    const controller = new AbortController();

    async function loadStorefront() {
      try {
        setLoading(true);
        setError("");
        setListings([]);

        const query = new URLSearchParams({
          marketplace: "true",
          sellerId,
          page: String(page),
        });

        const response = await fetch(`/api/listings?${query}`, {
          cache: "no-store",
          signal: controller.signal,
        });

        const data = await response.json();

        if (controller.signal.aborted) return;

        if (!response.ok || !data.success) {
          throw new Error(
            data.error || "Unable to load seller inventory."
          );
        }

        const sellerListings = (
          (data.listings || []) as Listing[]
        ).filter(
          (listing) => listing.sellerId === sellerId
        );

        setListings(sellerListings);
        setArtworkId(data.seller?.harborArtworkId ?? null);
        setSellerName(
          data.seller?.name ||
          sellerListings[0]?.seller ||
          getSellerById(sellerId)?.name ||
          ""
        );

        setTotal(Number(data.total));
        setDisplayedPage(Number(data.page));
        setTotalPages(Number(data.totalPages));
      } catch (err) {
        if (!controller.signal.aborted) {
          setError(
            err instanceof Error
              ? err.message
              : "Unable to load this storefront."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }

    if (sellerId) {
      void loadStorefront();
    }

    return () => controller.abort();
  }, [sellerId, page]);


  return (
    <main
  className="min-h-screen bg-[#071116] bg-cover bg-center bg-scroll sm:bg-fixed bg-no-repeat px-4 py-8 sm:px-6 sm:py-12 text-stone-100"
  style={{
    backgroundImage,
  }}
>
      <div className="mx-auto max-w-6xl">
        <Link
          href="/harbor-sellers"
          className="text-sm font-bold text-cyan-300 hover:text-cyan-100"
        >
          &#8592; Back to The Crew&apos;s Nest
        </Link>

        <p className="mt-10 text-sm font-bold uppercase tracking-[0.25em] text-cyan-300">
          Davey Jones Junk-N-Treasure
        </p>

        <h1 className="mt-3 font-serif text-4xl font-bold text-amber-200">
          {loading && !sellerName
            ? "Loading Storefront..."
            : sellerName || "Seller Storefront"}
        </h1>
        {!error && sellerName && (
          <HarborReputationScore
            key={sellerId}
            sellerId={sellerId}
            textColorClass="text-cyan-300"
          />
        )}

        <p tabIndex={0} className="mt-4 text-cyan-300 w-fit max-w-full rounded-sm hover:bg-slate-950/80 focus:bg-slate-950/80 active:bg-slate-950/80 transition-colors duration-150">
          Explore this seller&apos;s available treasures.
        </p>

        {error && (
          <p className="mt-8 text-red-300">{error}</p>
        )}

                {personalized && <div aria-hidden="true" className="min-h-[38svh] sm:min-h-[48svh]" />}

        <TreasureCollection personalized={personalized}>
        {!loading && !error && listings.length === 0 && (
          <p className="mt-8 text-stone-400">
            No active treasures are available from this seller.
          </p>
        )}

        <div className="mt-10 grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {listings.map((listing) => (
            <article
              key={listing.id}
              className="overflow-hidden rounded-3xl border border-amber-300/20 bg-slate-950/45 shadow-xl backdrop-blur-sm"
            >
              {listing.imageUrl && (
                <img
                  src={listing.imageUrl}
                  alt={listing.title}
                  className="h-52 w-full object-cover"
                />
              )}

              <div className="p-6">
                <p className="text-xs font-semibold uppercase tracking-widest text-cyan-300">
                  {listing.category}
                </p>

                <h2 className="mt-3 text-xl font-bold text-amber-200">
                  {listing.title}
                </h2>

                <p className="mt-3 line-clamp-3 text-sm text-stone-300">
                  {listing.description}
                </p>

                <p className="mt-5 text-2xl font-black text-amber-200">
                  ${(listing.priceCents / 100).toFixed(2)}
                </p>

                <Link
                  href={`/listing/${listing.slug}`}
                  className="mt-5 inline-block rounded-full bg-amber-300 px-5 py-2 font-bold text-slate-950 hover:bg-amber-200"
                >
                  View Treasure
                </Link>
              </div>
            </article>
          ))}
        </div>
        {loading && (
          <p role="status" className="mt-6 text-center text-amber-200">
            Loading treasures...
          </p>
        )}

        {!loading && !error && total > 0 && (
          <p aria-live="polite" className="mt-6 text-center text-sm text-stone-300">
            Showing {(displayedPage - 1) * 24 + 1}
            {" - "}
            {Math.min(displayedPage * 24, total)} of {total} treasures
          </p>
        )}

        {!loading && !error && totalPages > 1 && (
          <nav
            aria-label="Seller treasure pages"
            className="mt-8 flex flex-wrap items-center justify-center gap-3"
          >
            <button
              type="button"
              disabled={displayedPage <= 1}
              onClick={() => setPaging({
                sellerId,
                page: displayedPage - 1,
              })}
              className="rounded-full border border-amber-300/40 bg-slate-950/80 px-4 py-2 font-bold text-amber-200 disabled:opacity-40"
            >
              Previous
            </button>

            <span className="rounded-lg bg-slate-950/80 px-3 py-2 text-sm text-white">
              Page {displayedPage} of {totalPages}
            </span>

            <button
              type="button"
              disabled={displayedPage >= totalPages}
              onClick={() => setPaging({
                sellerId,
                page: displayedPage + 1,
              })}
              className="rounded-full border border-amber-300/40 bg-slate-950/80 px-4 py-2 font-bold text-amber-200 disabled:opacity-40"
            >
              Next
            </button>
          </nav>
        )}

        </TreasureCollection>
      </div>
    </main>
  );
}
