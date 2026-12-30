"use client";

import { useEffect, useState } from "react";
import { getSellerById } from "../../lib/sellers";
import HarborReputationScore from "../components/HarborReputationScore";
import type { ReputationScore } from "../../lib/harbor-seller-reputation";

type DirectorySeller = {
  id: string;
  name: string;
  memberYear: number;
  activeListings: number;
  reputation: ReputationScore | null;
};

export default function HarborSellersPage() {
  const [sellers, setSellers] = useState<DirectorySeller[]>([]);
  const [directoryLoading, setDirectoryLoading] = useState(true);
  const [directoryError, setDirectoryError] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [totalPages, setTotalPages] = useState(1);
  const [displayedPage, setDisplayedPage] = useState(1);

  function submitSearch(value: string) {
    setPage(1);
    setSearch(value.trim());
  }


  useEffect(() => {
    const controller = new AbortController();

    async function loadDirectory() {
      setDirectoryLoading(true);
      setDirectoryError("");
      setSellers([]);
      try {
        const response = await fetch(
          `/api/listings?${new URLSearchParams({ directory: "true", search, page: String(page) })}`,
          {
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const data = await response.json();

        if (
          !response.ok ||
          data.success !== true ||
          !Array.isArray(data.sellers)
        ) {
          throw new Error("Unable to load seller directory.");
        }

        if (!controller.signal.aborted) {
          setSellers(data.sellers);
          setTotal(Number(data.total));
          setTotalPages(Number(data.totalPages));
          setDisplayedPage(Number(data.page));
        }
      } catch {
        if (!controller.signal.aborted) {
          setDirectoryError(
            "The seller directory is temporarily unavailable."
          );
        }
      } finally {
        if (!controller.signal.aborted) {
          setDirectoryLoading(false);
        }
      }
    }

    loadDirectory();
    return () => controller.abort();
  }, [search, page]);
  const [stripeVerified, setStripeVerified] = useState<Record<string, "verified" | "pending" | "unavailable">>({});

  useEffect(() => {
    let cancelled = false;

    async function loadStripeStatuses() {
      const results = await Promise.all(
        sellers.map(async (seller) => {
          try {
            const response = await fetch(
              `/api/seller-payment-status?sellerId=${encodeURIComponent(seller.id)}`,
              { cache: "no-store" }
            );

            const data = await response.json();

            return [
              seller.id,
              !response.ok || data.ok !== true
                ? "unavailable"
                : data.readyForPayments === true
                  ? "verified"
                  : "pending"
            ] as const;
          } catch {
            return [seller.id, "unavailable"] as const;
          }
        })
      );

      if (!cancelled) {
        setStripeVerified(Object.fromEntries(results));
      }
    }

    loadStripeStatuses();

    return () => {
      cancelled = true;
    };
  }, [sellers]);

    const [savedSellerIds, setSavedSellerIds] = useState<string[]>([]);
  const [savingSellerId, setSavingSellerId] = useState<string | null>(null);
  const [saveSellerError, setSaveSellerError] = useState<string | null>(null);

  useEffect(() => {
    async function loadSavedSellers() {
      try {
        const response = await fetch("/api/saved-sellers", {
          cache: "no-store",
        });

        if (response.status === 401) {
          return;
        }

        if (!response.ok) {
          throw new Error("Unable to load saved sellers.");
        }

        const data = await response.json();

        if (data.success && Array.isArray(data.sellers)) {
          setSavedSellerIds(
            data.sellers.map((seller: { id: string }) => seller.id)
          );
        }
      } catch (error) {
        console.error("Unable to load saved sellers:", error);
        setSaveSellerError("Saved sellers could not be loaded.");
      }
    }

    loadSavedSellers();
  }, []);

  async function toggleSavedSeller(sellerId: string) {
    if (savingSellerId) return;

    const alreadySaved = savedSellerIds.includes(sellerId);

    setSavingSellerId(sellerId);
    setSaveSellerError(null);

    try {
      const response = await fetch("/api/saved-sellers", {
        method: alreadySaved ? "DELETE" : "POST",
        headers: {
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ sellerId }),
      });

      if (response.status === 401) {
        setSaveSellerError(
          "Please sign in to save your favorite sellers."
        );
        return;
      }

      if (!response.ok) {
        throw new Error("Unable to update saved seller.");
      }

      setSavedSellerIds((current) =>
        alreadySaved
          ? current.filter((id) => id !== sellerId)
          : current.includes(sellerId)
            ? current
            : [...current, sellerId]
      );
    } catch (error) {
      console.error("Save Seller failed:", error);
      setSaveSellerError(
        "Unable to update your saved sellers. Please try again."
      );
    } finally {
      setSavingSellerId(null);
    }
  }

  return (
    <main
      className="min-h-screen bg-slate-950 bg-cover bg-center bg-fixed bg-no-repeat text-white"
      style={{
        backgroundImage: "url('/harbor-sellers-background.png')",
      }}
    >
      <div className="min-h-screen bg-slate-950/5">
        <section className="mx-auto w-full max-w-7xl px-4 py-8 sm:px-6 sm:py-12 lg:py-16">
          <p className="text-sm font-black uppercase tracking-[0.35em] text-amber-300">
            Seller Directory
          </p>

          <h1 className="mt-4 break-words text-3xl font-black tracking-tight text-white sm:text-5xl lg:text-6xl">
            The Crew&apos;s Nest
          </h1>
{saveSellerError && (
  <div
    role="alert"
    className="mt-5 max-w-3xl rounded-xl border border-amber-300/40 bg-slate-950/80 px-5 py-3 text-amber-200"
  >
    {saveSellerError}
  </div>
)}
          <p className="mt-5 max-w-3xl text-lg leading-8 text-slate-200">
            Discover sellers, unusual treasures, and independent storefronts
            from around the Harbor.
          </p>

                    <form
            className="mt-6 flex flex-col gap-3 sm:flex-row"
            onSubmit={(event) => {
              event.preventDefault();
              submitSearch(searchInput);
            }}
          >
            <input
              type="search"
              value={searchInput}
              maxLength={120}
              onChange={(event) => setSearchInput(event.target.value)}
              aria-label="Search Harbor sellers"
              placeholder="Search sellers by name or category..."
              className="w-full min-w-0 rounded-xl border border-amber-300/40 bg-slate-950/80 px-4 py-3 text-white"
            />
            <button
              type="submit"
              className="shrink-0 rounded-xl bg-amber-300 px-5 py-3 font-bold text-slate-950"
            >
              Find Sellers
            </button>
            <button
              type="button"
              onClick={() => {
                setSearchInput("");
                submitSearch("");
              }}
              className="shrink-0 rounded-xl border border-amber-300/40 bg-slate-950/70 px-4 py-3 text-amber-200"
            >
              All Sellers
            </button>
          </form>

          <a
            href="/captains-locker/saved-sellers"
            className="mt-3 inline-block rounded-full border border-cyan-300/40 bg-slate-950/70 px-4 py-2 text-sm font-bold text-cyan-200"
          >
            &#9733; My Saved Sellers
          </a>

          {!directoryLoading && !directoryError && (
            <p className="mt-4 text-sm text-slate-200" aria-live="polite">
              {total === 0
                ? "No matching sellers"
                : `Showing ${(displayedPage - 1) * 12 + 1}-${Math.min(displayedPage * 12, total)} of ${total} sellers`}
            </p>
          )}
          {directoryLoading && (
            <p className="mt-6 text-slate-200" role="status">
              Loading Harbor sellers...
            </p>
          )}

          {directoryError && (
            <p className="mt-6 text-amber-200" role="alert">
              {directoryError}
            </p>
          )}

          {!directoryLoading && !directoryError && sellers.length === 0 && (
            <p className="mt-6 text-slate-200">
              {search ? "No sellers match your search." : "No registered Harbor sellers are available yet."}
            </p>
          )}

          <div className="mt-8 grid min-w-0 gap-5 lg:grid-cols-2">
            {sellers.map((seller) => (
              <article
                key={seller.id}
                className="min-w-0 rounded-2xl border border-amber-300/35 bg-slate-950/10 p-4 shadow-lg sm:p-6"
              >
                <div className="flex min-w-0 flex-col gap-4 sm:flex-row sm:items-start">
                  <div className="flex h-16 w-16 shrink-0 items-center justify-center rounded-full border border-amber-300/30 bg-slate-950/20 text-4xl sm:h-20 sm:w-20">
                    {getSellerById(seller.id)?.icon ?? "\u2693"}
                  </div>

                  <div>
                    <h2 className="break-words text-2xl font-black leading-tight text-amber-200 sm:text-3xl">
                      {seller.name}
                    </h2>

                    <a
  href={`/harbor-sellers/${seller.id}`}
  className="mt-4 inline-block rounded-full border border-amber-300/40 px-5 py-2 font-black text-amber-200 transition hover:bg-amber-300 hover:text-slate-950"
>
  Visit Seller Harbor
</a>

                    <button
                      type="button"
                      onClick={() => toggleSavedSeller(seller.id)}
                      disabled={savingSellerId !== null}
                      aria-pressed={savedSellerIds.includes(seller.id)}
                      className="mt-3 mr-3 inline-block rounded-full border border-cyan-300/50 bg-slate-950/60 px-5 py-2 font-black text-cyan-200 transition hover:bg-cyan-300 hover:text-slate-950 disabled:cursor-wait disabled:opacity-60"
                    >
                      {savingSellerId === seller.id
                        ? "Saving..."
                        : savedSellerIds.includes(seller.id)
                          ? "\u2605 Saved Seller"
                          : "\u2606 Save Seller"}
                    </button>
                    {stripeVerified[seller.id] === "verified" && (
                      <div className="mt-3">
                        <span className="inline-flex max-w-full items-center rounded-full border border-emerald-400/50 bg-emerald-950/60 px-3 py-2 text-xs font-bold text-emerald-300 sm:text-sm">
                          &#10003; Stripe Verified &mdash; Ready to Accept Payments
                        </span>
                      </div>
                    )}

                    {stripeVerified[seller.id] === "unavailable" && (
                      <div className="mt-3 text-sm text-amber-300">
                        Payment verification temporarily unavailable.
                      </div>
                    )}

                    {stripeVerified[seller.id] === "pending" && (
                      <div className="mt-3 text-sm text-slate-300">
                        Payment verification pending.
                      </div>
                    )}

                    <p className="mt-4 text-sm text-slate-300">
  Explore this seller&apos;s treasures and available listings.
</p>
                  </div>
                </div>

                <div className="mt-7 space-y-2 text-slate-200">




                  <p>&#9875; Harbor Member Since {seller.memberYear}</p>

<HarborReputationScore sellerId={seller.id} suppliedScore={seller.reputation ?? null} />


                  <p>&#128230; {seller.activeListings} Active {seller.activeListings === 1 ? "Listing" : "Listings"}</p>
                </div>


              </article>
            ))}
          </div>

          {!directoryLoading && !directoryError && totalPages > 1 && (
            <nav
              aria-label="Seller directory pages"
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
              <span className="rounded-lg bg-slate-950/70 px-3 py-2 text-sm text-white">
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
          <a
            href="/"
            className="mt-10 inline-block rounded-full border border-amber-300/40 bg-slate-950/70 px-6 py-3 font-black text-amber-200 transition hover:bg-amber-300 hover:text-slate-950"
          >
            &#8592; Return to Harbor
          </a>
        </section>
      </div>
    </main>
  );
}
