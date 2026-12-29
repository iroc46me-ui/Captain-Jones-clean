"use client";

import { useEffect, useState } from "react";
import {
  HARBOR_ARTWORK,
  getHarborArtwork,
} from "../../lib/harbor-artwork";

export default function ClaimYourHarbor() {
  const [selected, setSelected] = useState("");
  const artwork = getHarborArtwork(selected);
  const [saved, setSaved] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [available, setAvailable] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;

    async function loadSelection() {
      try {
        const response = await fetch("/api/me", {
          cache: "no-store",
        });
        const data = await response.json();

        if (!response.ok || !data.success || !data.seller) {
          throw new Error("Seller profile unavailable.");
        }

        if (active) {
          const value = data.seller.harborArtworkId ?? "";
          setSelected(value);
          setSaved(value);
          setAvailable(true);
        }
      } catch {
        if (active) {
          setError("Your saved Harbor could not be loaded.");
        }
      } finally {
        if (active) setLoading(false);
      }
    }

    loadSelection();
    return () => { active = false; };
  }, []);

  async function saveSelection() {
    if (!available || saving || !selected) return;

    setSaving(true);
    setMessage("");
    setError("");

    try {
      const response = await fetch("/api/me", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ harborArtworkId: selected }),
      });
      const data = await response.json();

      if (!response.ok || !data.success) {
        throw new Error(data.error || "Unable to save selection.");
      }

      setSaved(data.seller.harborArtworkId);
      setMessage("Your Harbor preference has been saved.");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Unable to save.");
    } finally {
      setSaving(false);
    }
  }

  return (
    <details className="mt-6 rounded-3xl border border-amber-300/30 bg-slate-950/75 p-4 sm:p-6">
      <summary className="cursor-pointer font-serif text-2xl font-bold text-amber-200">
        Claim Your Harbor
      </summary>

      <p className="mt-3 text-sm text-stone-200">
        Give your storefront an environment of its own.
        Explore our artwork collection and preview your Harbor.
      </p>

      <div className="mt-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
        {HARBOR_ARTWORK.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={selected === item.id}
            disabled={loading || saving}
            onClick={() => {
              setSelected(item.id);
              setMessage("");
              setError("");
            }}
            className={`overflow-hidden rounded-2xl border text-left ${
              selected === item.id
                ? "border-amber-300 ring-2 ring-amber-300"
                : "border-cyan-300/30"
            }`}
          >
            <img
              src={item.image}
              alt={item.name}
              className="aspect-video w-full object-cover"
            />
            <span className="block p-3 font-bold text-amber-200">
              {item.name}
            </span>
          </button>
        ))}
      </div>

      <button
        type="button"
        disabled={loading || saving}
        aria-pressed={selected === "standard"}
        onClick={() => {
          setSelected("standard");
          setMessage("");
          setError("");
        }}
        className={`mt-4 w-full rounded-xl border p-3 text-sm font-bold ${
          selected === "standard"
            ? "border-amber-300 text-amber-200"
            : "border-cyan-300/30 text-cyan-100"
        }`}
      >
        Use standard storefront
      </button>

      {artwork && (
        <div className="mt-6">
          <p className="mb-3 font-bold text-amber-200">
            Your Harbor preview
          </p>
          <div
            className="flex min-h-[55svh] flex-col justify-between rounded-2xl border border-amber-300/30 bg-cover bg-center p-4"
            style={{ backgroundImage: `url("${artwork.image}")` }}
          >
            <p className="self-start rounded-xl bg-slate-950/75 p-3 font-serif text-xl font-bold text-amber-200">
              Your Personalized Harbor
            </p>
            <p className="rounded-xl bg-slate-950/80 p-3 text-center font-bold text-amber-200">
              Explore My Treasures
            </p>
          </div>
        </div>
      )}

      <button
        type="button"
        disabled={loading || saving} onClick={() => { setSelected(saved); setMessage(""); setError(""); }}
        className="mt-4 rounded-xl border border-cyan-300/30 px-4 py-2 text-sm text-cyan-100"
      >
        Reset to saved selection
      </button>

      <button
        type="button"
        disabled={loading || saving || !available || !selected || selected === saved}
        onClick={saveSelection}
        className="mt-4 block w-full rounded-xl bg-amber-300 px-5 py-3 font-bold text-slate-950 disabled:opacity-40"
      >
        {saving ? "Saving..." : "Save Harbor preference"}
      </button>

      {loading && (
        <p className="mt-3 text-sm text-cyan-100">Loading your Harbor...</p>
      )}
      {message && (
        <p role="status" className="mt-3 text-sm text-emerald-300">{message}</p>
      )}
      {error && (
        <p role="alert" className="mt-3 text-sm text-red-300">{error}</p>
      )}

      <p className="mt-4 text-sm text-stone-300">
        Preview your choice before saving your preference.
        Choose from our curated Harbor artwork collection to personalize your storefront.
      </p>
    </details>
  );
}
