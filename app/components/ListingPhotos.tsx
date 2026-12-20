"use client";

import { useEffect, useRef, useState } from "react";
import { ListingPhoto, MAX_PHOTOS, photoValidationError, PHOTO_TYPES, uploadPhotos } from "../../lib/listing-photo-upload";

export function useListingPhotos() {
  const [photos, setPhotos] = useState<ListingPhoto[]>([]);
  const [busy, setBusy] = useState(false);
  const [changed, setChanged] = useState(false);
  const [notice, setNotice] = useState("");
  const current = useRef<ListingPhoto[]>([]);
  const locked = useRef(false);
  const previews = useRef(new Set<string>());

  useEffect(() => {
    const urls = previews.current;
    return () => { for (const url of urls) URL.revokeObjectURL(url); urls.clear(); };
  }, []);

  function replace(next: ListingPhoto[]) {
    current.current = next;
    setPhotos(next);
  }

  function load(urls: string[]) {
    replace(urls.map((url, index) => ({
      id: `saved-${index}`, name: `Existing photo ${index + 1}`, preview: url, url, status: "uploaded",
    })));
    setChanged(false);
  }

  function add(files: File[]) {
    if (locked.current || !files.length) return;
    const remaining = Math.max(0, MAX_PHOTOS - current.current.length);
    const selected = files.slice(0, remaining);
    setNotice(files.length > remaining ? `Only ${remaining} more photo(s) fit. The remaining files were not added.` : "");
    if (!selected.length) return;
    const added = selected.map((file): ListingPhoto => {
      const error = photoValidationError(file);
      const preview = error ? "" : URL.createObjectURL(file);
      if (preview) previews.current.add(preview);
      return { id: crypto.randomUUID(), name: file.name, file, preview, status: error ? "error" : "ready", error };
    });
    replace([...current.current, ...added]);
    setChanged(true);
  }

  function remove(id: string) {
    if (locked.current) return;
    const photo = current.current.find((item) => item.id === id);
    if (photo && previews.current.delete(photo.preview)) URL.revokeObjectURL(photo.preview);
    replace(current.current.filter((item) => item.id !== id));
    setChanged(true);
    setNotice("");
  }

  function moveEarlier(id: string) {
    if (locked.current) return;
    const next = [...current.current];
    const index = next.findIndex((item) => item.id === id);
    if (index <= 0) return;
    [next[index - 1], next[index]] = [next[index], next[index - 1]];
    replace(next);
    setChanged(true);
  }

  function update(photo: ListingPhoto) {
    replace(current.current.map((item) => item.id === photo.id ? photo : item));
  }

  // A synchronous ref prevents double-clicks before React has rendered disabled controls.
  function begin() {
    if (locked.current) return false;
    locked.current = true;
    setBusy(true);
    return true;
  }

  function end() {
    locked.current = false;
    setBusy(false);
  }

  function uploadAll() {
    return uploadPhotos(current.current, update);
  }

  async function retry(id: string) {
    const photo = current.current.find((item) => item.id === id);
    if (!photo || photo.url || !begin()) return;
    try {
      await uploadPhotos([photo], update);
    } finally {
      end();
    }
  }

  return { photos, busy, changed, notice, load, add, remove, moveEarlier, begin, end, uploadAll, retry };
}

export function ListingPhotos({ manager }: { manager: ReturnType<typeof useListingPhotos> }) {
  const { photos, busy, notice, add, remove, moveEarlier, retry } = manager;
  return (
    <section className="min-w-0 rounded-3xl border border-amber-300/20 bg-gradient-to-b from-amber-300/10 to-transparent p-4 sm:p-6">
      <p className="text-xs font-semibold uppercase tracking-[0.24em] text-amber-300">Treasure Images</p>
      <div className="mt-5 min-w-0 rounded-2xl border border-dashed border-white/20 bg-slate-950/50 p-3 sm:p-4">
        {photos[0]?.preview ? (
          <img src={photos[0].preview} alt="Main treasure preview" className="mb-4 h-48 w-full rounded-xl object-contain sm:h-56" />
        ) : !photos.length ? (
          <div className="mb-4 flex min-h-32 items-center justify-center rounded-xl bg-slate-900/70 p-3 text-center text-sm text-stone-400">Your treasure photo will appear here.</div>
        ) : null}
        <div className="space-y-3">
          {photos.map((photo, index) => (
            <div key={photo.id} className="min-w-0 rounded-xl border border-white/15 bg-slate-950/50 p-3">
              <div className="flex min-w-0 items-start gap-3">
                {photo.preview && <img src={photo.preview} alt={`Photo ${index + 1}`} className="h-14 w-14 shrink-0 rounded-lg object-cover" />}
                <div className="min-w-0 flex-1">
                  <p className="text-xs font-semibold text-amber-200">{index === 0 ? "Main photo" : `Photo ${index + 1}`}</p>
                  <p className="break-all text-sm text-stone-200">{photo.name}</p>
                  <p role="status" className={`text-xs ${photo.status === "error" ? "text-red-300" : "text-cyan-200"}`}>
                    {photo.status === "ready" ? "Ready to upload" : photo.status === "preparing" ? "Preparing…" : photo.status === "uploading" ? "Uploading…" : photo.status === "uploaded" ? "Uploaded" : "Needs attention"}
                    {photo.resized ? " · Resized" : ""}
                  </p>
                </div>
              </div>
              {photo.error && <p role="alert" className="mt-2 break-words text-sm text-red-200">{photo.error}</p>}
              <div className="mt-3 flex flex-wrap gap-2">
                {photo.status === "error" && photo.file && !photoValidationError(photo.file) && <button type="button" disabled={busy} onClick={() => void retry(photo.id)} className="min-h-11 rounded-lg border border-cyan-300/30 px-3 text-sm font-semibold text-cyan-100 disabled:opacity-40">Retry</button>}
                {index > 0 && <button type="button" disabled={busy} onClick={() => moveEarlier(photo.id)} className="min-h-11 rounded-lg border border-amber-300/30 px-3 text-sm font-semibold text-amber-200 disabled:opacity-40">{index === 1 ? "Make main" : "Move earlier"}</button>}
                <button type="button" disabled={busy} onClick={() => remove(photo.id)} className="min-h-11 rounded-lg border border-red-400/30 px-3 text-sm font-semibold text-red-200 disabled:opacity-40">Remove</button>
              </div>
            </div>
          ))}
        </div>
        <label className="mt-4 block text-sm font-semibold text-stone-300">
          Add photos ({photos.length}/{MAX_PHOTOS})
          <input type="file" accept={PHOTO_TYPES.join(",")} multiple disabled={busy || photos.length >= MAX_PHOTOS}
            onChange={(event) => { add(Array.from(event.target.files || [])); event.target.value = ""; }}
            className="mt-2 block w-full min-w-0 max-w-full text-sm text-stone-300 file:mr-2 file:rounded-full file:border-0 file:bg-amber-300 file:px-3 file:py-3 file:font-bold file:text-slate-950 disabled:opacity-50" />
        </label>
        {notice && <p role="status" className="mt-2 text-sm text-amber-200">{notice}</p>}
        <p className="mt-3 text-xs leading-5 text-stone-400">JPEG, PNG, WebP or GIF. Large JPEG, PNG and WebP photos are resized when possible before upload. GIFs must be 4 MB or smaller. The first photo is the main listing image.</p>
      </div>
    </section>
  );
}
