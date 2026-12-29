"use client";

import { useEffect, useState } from "react";

type Props =
  | { sellerId: string; buyerOrderId?: never; suppliedScore?: Score | null; textColorClass?: string }
  | { buyerOrderId: string; sellerId?: never; suppliedScore?: never; textColorClass?: never };

type Score = {
  positive: number;
  negative: number;
  total: number;
  percentPositive: number | null;
};

export default function HarborReputationScore({
  sellerId,
  buyerOrderId,
  suppliedScore,
  textColorClass,
}: Props) {
  const [fetchedScore, setScore] = useState<Score | null>(null);
  const [fetchUnavailable, setUnavailable] = useState(false);
  const highlightClass = textColorClass
    ? "w-fit max-w-full rounded-sm hover:bg-slate-950/80 focus:bg-slate-950/80 active:bg-slate-950/80 transition-colors duration-150"
    : "";
  const supplied = suppliedScore !== undefined;
  const score = supplied ? suppliedScore : fetchedScore;
  const unavailable = supplied
    ? suppliedScore === null : fetchUnavailable;

  useEffect(() => {
    if (supplied) return;
    const controller = new AbortController();

    setScore(null);
    setUnavailable(false);

    const query = sellerId !== undefined
      ? new URLSearchParams({ sellerId })
      : new URLSearchParams({
          buyerOrderId: buyerOrderId || "",
        });

    async function load() {
      try {
        const response = await fetch(
          `/api/harbor-reputation?${query}`,
          {
            cache: "no-store",
            signal: controller.signal,
          }
        );

        const data = await response.json();

        if (!response.ok || !data.success) {
          throw new Error("Reputation unavailable.");
        }

        if (!controller.signal.aborted) {
          setScore(data);
        }
      } catch {
        if (!controller.signal.aborted) {
          setUnavailable(true);
        }
      }
    }

    load();
    return () => controller.abort();
  }, [sellerId, buyerOrderId, supplied]);

  return (
    <div className="mt-2 min-w-0 text-sm">
      <p tabIndex={textColorClass ? 0 : undefined} className={`font-semibold ${textColorClass ?? "text-amber-100"} ${highlightClass}`}>
        {buyerOrderId ? "Buyer Reputation" : "Harbor Reputation"}
      </p>

      <div aria-live="polite">
        {unavailable ? (
          <p tabIndex={textColorClass ? 0 : undefined} className={`${textColorClass ?? "text-stone-400"} ${highlightClass}`}>
            Reputation unavailable
          </p>
        ) : !score ? (
          <p tabIndex={textColorClass ? 0 : undefined} className={`${textColorClass ?? "text-stone-400"} ${highlightClass}`}>
            Loading reputation...
          </p>
        ) : score.total === 0 ? (
          <p tabIndex={textColorClass ? 0 : undefined} className={`${textColorClass ?? "text-stone-400"} ${highlightClass}`}>Not yet rated</p>
        ) : (
          <>
            <p className="font-bold text-amber-100">
              {score.percentPositive}% positive
            </p>

            <div className="mt-1 flex flex-wrap gap-x-3 gap-y-1">
              <span className="text-emerald-200">
                {"\uD83D\uDC4D"} {score.positive} positive
              </span>
              <span className="text-rose-300">
                {"\uD83D\uDC4E"} {score.negative} negative
              </span>
            </div>

            <p tabIndex={textColorClass ? 0 : undefined} className={`mt-1 text-xs ${textColorClass ?? "text-stone-400"} ${highlightClass}`}>
              {score.total} transaction{" "}
              {score.total === 1 ? "rating" : "ratings"}
            </p>
          </>
        )}
      </div>
    </div>
  );
}