"use client";
import { LISTING_CONDITIONS } from "../../lib/listing-conditions";
import Link from "next/link";
import { useEffect, useState } from "react";
import { Search } from "lucide-react";
import TreasureCard from "./TreasureCard";

type MarketplaceItem = {
  title: string;
  slug: string;
  image?: string;
  price: string;
  priceCents?: number;
  category: string;
  tag: string;
  seller: string;
  description: string;
  condition?: string;
  shipping?: string;
  status?: string;
  createdAt?: string;
};

type ApiListing = {
  id: string;
  slug: string;
  title: string;
  description: string;
  priceCents: number;
  category: string;
  condition?: string | null;
  shipping?: string | null;
  imageUrl?: string | null;
  status?: string;
  createdAt?: string;
  seller: string;
};


const categories = [
  "Gold & Prospecting",
  "Antiques",
  "Tools",
  "RV & Auto",
  "Collectibles",
  "Handmade",
  "Estate Finds",
  "Oddities",
  "Local Pickup",

];

export default function Marketplace() {
  const [query, setQuery] = useState("");
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [conditionFilter, setConditionFilter] = useState("");
  const [selectedCategory, setSelectedCategory] =
    useState("All Treasure");

  const [databaseItems, setDatabaseItems] = useState<MarketplaceItem[]>([]);
  const [conditions, setConditions] = useState<string[]>([]);
  const [loadingListings, setLoadingListings] = useState(true);
  const [listingError, setListingError] = useState("");
  const [page, setPage] = useState(1);
  const [displayedPage, setDisplayedPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);

  useEffect(() => {
    const controller = new AbortController();

    setLoadingListings(true);
    setListingError("");
    setDatabaseItems([]);

    const timer = setTimeout(async () => {
      try {
        const params = new URLSearchParams({
          marketplace: "true",
          search: query.trim(),
          category: selectedCategory === "All Treasure"
            ? "" : selectedCategory,
          condition: conditionFilter,
          minPrice,
          maxPrice,
          page: String(page),
        });

        const response = await fetch(
          `/api/listings?${params}`,
          {
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const data = await response.json();

        if (controller.signal.aborted) return;

        if (!response.ok || !data.success) {
          throw new Error(
            data.error || "Unable to load marketplace treasures."
          );
        }

        const convertedItems: MarketplaceItem[] = (
          data.listings as ApiListing[]
        ).map((item) => ({
          title: item.title,
          slug: item.slug,
          image: item.imageUrl || undefined,
          price: `$${(item.priceCents / 100).toFixed(2)}`,
          priceCents: item.priceCents,
          category: item.category,
          tag: "New Listing",
          seller: item.seller,
          description: item.description,
          condition: item.condition || undefined,
          shipping: item.shipping || undefined,
          status: item.status,
          createdAt: item.createdAt,
        }));

        setDatabaseItems(convertedItems);
        setConditions(data.conditions ?? []);
        setTotal(Number(data.total));
        setTotalPages(Number(data.totalPages));
        setDisplayedPage(Number(data.page));
      } catch (error) {
        if (!controller.signal.aborted) {
          setListingError(
            error instanceof Error
              ? error.message
              : "Unable to load marketplace treasures."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoadingListings(false);
        }
      }
    }, 350);

    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, selectedCategory, minPrice, maxPrice, conditionFilter, page]);

  const visibleItems = databaseItems;

    return (
    <section
      id="marketplace"
      className="relative isolate min-h-screen overflow-hidden px-4 py-5 text-slate-100"
    >
      {/* Stationary underwater background */}
      <div
        aria-hidden="true"
        className="pointer-events-none fixed inset-0 -z-10 bg-cover bg-center bg-no-repeat"
        style={{
          backgroundImage:
            "linear-gradient(to bottom, rgba(0,20,34,0.48) 0%, rgba(0,20,34,0.18) 35%, transparent 65%), url('/public-marketplace-background-clean.png')",
        }}
      />

      <div className="mx-auto max-w-7xl">
        <div className="flex flex-col justify-between gap-6 md:flex-row md:items-end">
          <div>
  <Link
    href="/"
    className="mb-3 inline-flex items-center gap-2 rounded-full border border-amber-300/40 bg-slate-950/60 px-4 py-2 text-sm font-bold text-amber-100 transition-all duration-300 hover:-translate-y-1 hover:border-amber-300 hover:shadow-[0_0_22px_rgba(252,211,77,0.35)]"
  >
    &#9875; Home
  </Link>

  <p className="text-sm font-bold uppercase tracking-[0.3em] text-amber-200">
    Treasure Deck
  </p>

            <h2 className="mt-1 text-3xl font-bold tracking-tight text-slate-100 [text-shadow:0_1px_2px_rgba(0,0,0,0.95)] sm:text-4xl">
              Search All Treasures
            </h2>

            <p className="mt-3 max-w-2xl font-semibold text-slate-100 [text-shadow:0_1px_2px_rgba(0,0,0,0.95)]">
              Search the deck, explore the categories and place
              memorable finds under Harbor Watch.
            </p>

            {loadingListings && (
              <p className="mt-2 text-sm text-cyan-200">
                Loading fresh treasure...
              </p>
            )}
          </div>

          <div className="relative w-full md:max-w-sm">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute left-4 top-1/2 h-5 w-5 -translate-y-1/2 text-slate-400"
            />

            <input
              value={query}
              maxLength={160}
              onChange={(event) =>
                { setPage(1); setQuery(event.target.value); }
              }
              aria-label="Search All Treasures" placeholder="Search all sellers and treasures..."
              className="w-full rounded-2xl border border-cyan-300/20 bg-slate-950/70 py-3 pl-12 pr-4 text-white outline-none transition placeholder:text-slate-500 focus:border-amber-300/70 focus:ring-2 focus:ring-amber-300/20"
            />
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 rounded-2xl border border-cyan-300/20 bg-slate-950/70 p-3 sm:grid-cols-4">
          <label className="min-w-0 text-sm text-slate-200">
            Min price ($)
            <input
              type="number"
              min="0"
              step="0.01"
              value={minPrice}
              onChange={(e) => { setPage(1); setMinPrice(e.target.value); }}
              placeholder="Any"
              className="mt-1 w-full min-w-0 rounded-lg border border-cyan-300/30 bg-slate-900 p-2 text-white"
            />
          </label>
          <label className="min-w-0 text-sm text-slate-200">
            Max price ($)
            <input
              type="number"
              min="0"
              step="0.01"
              value={maxPrice}
              onChange={(e) => { setPage(1); setMaxPrice(e.target.value); }}
              placeholder="Any"
              className="mt-1 w-full min-w-0 rounded-lg border border-cyan-300/30 bg-slate-900 p-2 text-white"
            />
          </label>
          <label className="min-w-0 text-sm text-slate-200">
            Condition
            <select
              value={conditionFilter}
              onChange={(e) => { setPage(1); setConditionFilter(e.target.value); }}
              className="mt-1 w-full min-w-0 rounded-lg border border-cyan-300/30 bg-slate-900 p-2 text-white"
            >
              <option value="">Any condition</option>
              {Array.from(new Set([
                ...LISTING_CONDITIONS,
                ...conditions,
              ])).map((condition) => (
                <option key={condition} value={condition}>
                  {condition}
                </option>
              ))}
            </select>
          </label>
          <button
            type="button"
            onClick={() => {
                              setPage(1);
                setQuery("");
              setSelectedCategory("All Treasure");
              setMinPrice("");
              setMaxPrice("");
              setConditionFilter("");
            }}
            className="self-end rounded-lg border border-amber-300/40 p-2 text-sm font-semibold text-amber-200"
          >
            Clear filters
          </button>
        </div>

        {!loadingListings && !listingError && (
          <p aria-live="polite" className="mt-3 text-sm text-cyan-100">
            {total} matching treasures{total > 0 && ` - Showing ${(displayedPage - 1) * 24 + 1}-${Math.min(displayedPage * 24, total)}`}
          </p>
        )}

        <div className="mt-4 flex flex-wrap gap-2">
  {["All Treasure", ...categories].map((category) => {
    const isActive = selectedCategory === category;

    if (category === "Local Pickup") {
      return (
        <Link
          key={category}
          href="/local-pickup"
          className="rounded-full border border-cyan-300/30 bg-cyan-400/10 px-4 py-2 text-sm font-semibold text-white transition-all duration-300 hover:-translate-y-1 hover:border-amber-300/70"
        >
          {category}
        </Link>
      );
    }

    return (
      <button
        key={category}
        type="button"
        onClick={() => { setPage(1); setSelectedCategory(category); }}
        className={`rounded-full border px-4 py-2 text-sm font-semibold transition-all duration-300 ${
          isActive
            ? "scale-105 border-amber-300 bg-amber-300 text-slate-950 shadow-lg shadow-amber-300/40"
            : "border-cyan-300/30 bg-cyan-400/10 text-white hover:-translate-y-1 hover:border-amber-300/70"
        }`}
      >
        {category}
      </button>
    );
  })}
</div>

        <div
          key={`${selectedCategory}-${query}`}
          className="mt-4 grid gap-4 animate-[fadeInUp_400ms_ease-out] grid-cols-2 md:grid-cols-3 xl:grid-cols-4"
        >
          {visibleItems.map((item, index) => (
            <TreasureCard
              key={`${item.slug}-${index}`}
              item={item}
              featured={
                item.title === "Desert Nugget Digger"
              }
            />
          ))}
        </div>

        {listingError && (
          <p role="alert" className="mt-6 rounded-xl bg-slate-950/80 p-4 text-red-200">
            {listingError}
          </p>
        )}

        {!loadingListings && !listingError && totalPages > 1 && (
          <nav
            aria-label="Treasure marketplace pages"
            className="mt-8 flex flex-wrap items-center justify-center gap-3"
          >
            <button
              type="button"
              disabled={displayedPage <= 1}
              onClick={() => setPage(displayedPage - 1)}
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
              onClick={() => setPage(displayedPage + 1)}
              className="rounded-full border border-amber-300/40 bg-slate-950/80 px-4 py-2 font-bold text-amber-200 disabled:opacity-40"
            >
              Next
            </button>
          </nav>
        )}

        {visibleItems.length === 0 &&
          !loadingListings && !listingError && (
            <div className="mt-8 rounded-3xl border border-cyan-300/20 bg-white/[0.04] px-6 py-14 text-center">
              <p className="font-serif text-2xl text-amber-200">
                No treasure found
              </p>

              <p className="mt-2 text-slate-400">
                Try another search or choose a different
                category.
              </p>
            </div>
          )}
      </div>
    </section>
  );
}






