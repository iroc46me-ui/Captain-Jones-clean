"use client";

import { useState } from "react";

type Props = {
  orderId: string;
  role: "buyer" | "seller";
  eligible: boolean;
  submitted: boolean | null;
};

export default function HarborFeedback({
  orderId,
  role,
  eligible,
  submitted,
}: Props) {
  const [choice, setChoice] = useState<boolean | null>(null);
  const [saved, setSaved] = useState<boolean | null>(submitted);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    if (choice === null || saving || saved !== null) return;

    setSaving(true);
    setError("");

    try {
      const response = await fetch("/api/harbor-reputation", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orderId,
          role,
          positive: choice,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to save feedback.");
      }

      setSaved(choice);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : "Unable to save feedback."
      );
    } finally {
      setSaving(false);
    }
  }

  if (saved !== null) {
    return (
      <p className="mt-3 text-sm text-emerald-200" role="status">
        {saved ? "Positive" : "Negative"} feedback recorded.
        Thank you.
      </p>
    );
  }

  if (!eligible) return null;

  return (
    <section className="mt-4 w-full min-w-0 rounded-xl border border-amber-300/25 bg-slate-950/60 p-3">
      <h4 className="font-semibold text-amber-100">
        Harbor Reputation
      </h4>

      <p className="mt-1 text-sm text-stone-300">
        How was your experience with this{" "}
        {role === "buyer" ? "seller" : "buyer"}?
      </p>

      <div className="mt-3 grid grid-cols-2 gap-2">
        {([true, false] as const).map(positive => (
          <button
            key={String(positive)}
            type="button"
            disabled={saving}
            aria-pressed={choice === positive}
            onClick={() => setChoice(positive)}
            className={`min-w-0 rounded-xl border px-2 py-3 text-sm font-semibold transition ${
              choice === positive
                ? positive
                  ? "border-emerald-300 bg-emerald-400/20 text-emerald-100"
                  : "border-rose-300 bg-rose-400/20 text-rose-100"
                : "border-white/20 text-stone-200 hover:border-amber-300"
            }`}
          >
            <span aria-hidden="true">
              {positive ? "\uD83D\uDC4D" : "\uD83D\uDC4E"}
            </span>{" "}
            {positive ? "Positive" : "Negative"}
          </button>
        ))}
      </div>

      {choice !== null && (
        <>
          <p className="mt-3 text-xs text-stone-400">
            Feedback is final once submitted.
          </p>

          <button
            type="button"
            disabled={saving}
            onClick={submit}
            className="mt-2 w-full rounded-full bg-amber-300 px-4 py-2.5 text-sm font-bold text-slate-950 disabled:opacity-50"
          >
            {saving ? "Saving..." : "Confirm Feedback"}
          </button>
        </>
      )}

      {error && (
        <p role="alert" className="mt-2 text-sm text-rose-300">
          {error}
        </p>
      )}

      <p className="mt-3 text-xs text-stone-400">
        Feedback does not request a refund or report a payment problem.
      </p>
    </section>
  );
}