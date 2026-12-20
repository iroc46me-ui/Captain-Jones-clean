// Browser-side photo preparation and upload. The server remains authoritative.
export const MAX_PHOTOS = 6;
export const MAX_IMAGE_SIZE = 4 * 1024 * 1024;
export const PHOTO_TYPES = ["image/jpeg", "image/png", "image/webp", "image/gif"];

export type ListingPhoto = {
  id: string;
  name: string;
  preview: string;
  file?: File;
  url?: string;
  status: "ready" | "preparing" | "uploading" | "uploaded" | "error";
  error?: string;
  resized?: boolean;
};

export function photoValidationError(file: File): string | undefined {
  if (!PHOTO_TYPES.includes(file.type)) {
    return "Unsupported format. Choose a JPEG, PNG, WebP or GIF. Convert HEIC/HEIF photos first.";
  }
  if (!file.size) return "This file is empty. Choose another photo.";
  if (file.type === "image/gif" && file.size > MAX_IMAGE_SIZE) {
    return "GIFs must be 4 MB or smaller. Choose a smaller GIF to preserve animation.";
  }
}

export async function preparePhoto(file: File): Promise<File> {
  const error = photoValidationError(file);
  if (error) throw new Error(error);
  if (file.size <= MAX_IMAGE_SIZE) return file;

  const preview = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = preview;
    try {
      await image.decode();
    } catch {
      throw new Error("This photo could not be opened for resizing. Choose another photo.");
    }
    const canvas = document.createElement("canvas");
    const context = canvas.getContext("2d");
    if (!context) throw new Error("Your browser could not resize this photo.");
    try {
      let scale = Math.min(1, 2400 / Math.max(image.naturalWidth, image.naturalHeight));
      // Bound both canvas dimensions and attempts; retain aspect ratio and format.
      for (let attempt = 0; attempt < 9; attempt++) {
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob(resolve, file.type, 0.86 - Math.min(attempt, 4) * 0.07)
        );
        if (blob && blob.size > 0 && blob.size <= MAX_IMAGE_SIZE && blob.type === file.type) {
          return new File([blob], file.name, { type: blob.type });
        }
        scale *= 0.75;
      }
    } finally {
      canvas.width = canvas.height = 0;
    }
    throw new Error("This photo could not be resized below 4 MB. Try a smaller copy.");
  } finally {
    URL.revokeObjectURL(preview);
  }
}

export async function sendPhoto(file: File, request: typeof fetch = fetch): Promise<string> {
  const form = new FormData();
  form.append("file", file);
  let response: Response;
  try {
    response = await request("/api/upload", { method: "POST", body: form });
  } catch {
    throw new Error("Could not connect to the photo upload service. Check your connection and retry.");
  }
  const data = await response.json().catch(() => null);
  if (response.ok && data?.success && typeof data.url === "string" && data.url) return data.url;
  if (response.status === 401) throw new Error("Your sign-in has expired. Sign in again before retrying.");
  if (typeof data?.error === "string" && data.error.trim()) throw new Error(data.error);
  if (response.status === 413) throw new Error("The server rejected this photo as too large. Try a smaller copy.");
  throw new Error(`Photo upload failed (HTTP ${response.status}). Please retry.`);
}

// Process all pending photos, even if one fails. Retain each successful URL immediately.
export async function uploadPhotos(
  photos: ListingPhoto[],
  update: (photo: ListingPhoto) => void,
  prepare: (file: File) => Promise<File> = preparePhoto,
  upload: (file: File) => Promise<string> = sendPhoto,
): Promise<string[] | null> {
  const results: (string | undefined)[] = [];
  for (const photo of photos) {
    if (photo.url) {
      results.push(photo.url);
      continue;
    }
    const file = photo.file;
    if (!file) {
      update({ ...photo, status: "error", error: "No photo file is available. Remove it and add it again." });
      results.push(undefined);
      continue;
    }
    let current = photo;
    try {
      update({ ...current, status: "preparing", error: undefined });
      const prepared = await prepare(file);
      current = { ...current, file: prepared, resized: photo.resized || prepared !== file, status: "uploading", error: undefined };
      update(current);
      const url = await upload(prepared);
      update({ ...current, url, status: "uploaded", error: undefined });
      results.push(url);
    } catch (error) {
      update({ ...current, status: "error", error: error instanceof Error ? error.message : "Photo upload failed. Please retry." });
      results.push(undefined);
    }
  }
  return results.every((url): url is string => typeof url === "string") ? results : null;
}
