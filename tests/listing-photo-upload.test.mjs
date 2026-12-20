import { test } from "node:test";
import assert from "node:assert/strict";
import { MAX_IMAGE_SIZE, photoValidationError, preparePhoto, sendPhoto, uploadPhotos } from "../lib/listing-photo-upload.ts";

const image = (name, type = "image/jpeg", size = 8) => new File([new Uint8Array(size)], name, { type });
const pending = (id) => ({ id, name: id + ".jpg", preview: "", file: image(id + ".jpg"), status: "ready" });

test("valid formats, empty files, unsupported formats, and oversized GIF", async () => {
  for (const type of ["image/jpeg", "image/png", "image/webp", "image/gif"]) {
    const file = image("test", type);
    assert.equal(photoValidationError(file), undefined);
    assert.equal(await preparePhoto(file), file);
  }
  assert.match(photoValidationError(image("test.heic", "image/heic")), /Unsupported format/);
  assert.match(photoValidationError(image("test.jpg", "image/jpeg", 0)), /empty/);
  assert.match(photoValidationError(image("test.gif", "image/gif", MAX_IMAGE_SIZE + 1)), /GIFs must/);
  assert.equal(photoValidationError(image("large.jpg", "image/jpeg", MAX_IMAGE_SIZE + 1)), undefined);
});

test("HTTP errors preserve server detail, non-JSON 413 and network errors are actionable", async () => {
  const file = image("test.jpg");
  await assert.rejects(sendPhoto(file, async () => Response.json({ error: "Seller account was not found." }, { status: 403 })), /Seller account was not found/);
  await assert.rejects(sendPhoto(file, async () => new Response("too large", { status: 413 })), /too large/);
  await assert.rejects(sendPhoto(file, async () => new Response("unauthorized", { status: 401 })), /sign-in/);
  await assert.rejects(sendPhoto(file, async () => { throw new Error("offline"); }), /connection/);
  await assert.rejects(sendPhoto(file, async () => Response.json({ success: true })), /HTTP 200/);
  assert.equal(await sendPhoto(file, async (url, options) => {
    assert.equal(url, "/api/upload");
    assert.equal(options.method, "POST");
    assert.equal(options.body.get("file").name, file.name);
    return Response.json({ success: true, url: "https://example.test/photo" });
  }), "https://example.test/photo");
});

test("a failure does not discard successes or prevent later photos; retry preserves order", async () => {
  let photos = [{ id: "existing", name: "existing", preview: "old", url: "old", status: "uploaded" }, pending("a"), pending("b"), pending("c")];
  const attempts = [];
  let fail = true;
  const update = (photo) => { photos = photos.map((p) => p.id === photo.id ? photo : p); };
  const upload = async (file) => {
    attempts.push(file.name);
    if (file.name === "b.jpg" && fail) throw new Error("temporary error");
    return file.name;
  };
  const prepare = async (file) => file;
  assert.equal(await uploadPhotos(photos, update, prepare, upload), null);
  assert.deepEqual(attempts, ["a.jpg", "b.jpg", "c.jpg"]);
  assert.deepEqual(photos.map(p => p.status), ["uploaded", "uploaded", "error", "uploaded"]);
  assert.equal(photos[2].error, "temporary error");
  fail = false;
  assert.deepEqual(await uploadPhotos(photos, update, prepare, upload), ["old", "a.jpg", "b.jpg", "c.jpg"]);
  assert.deepEqual(attempts, ["a.jpg", "b.jpg", "c.jpg", "b.jpg"]);
  photos = [photos[3], photos[0], photos[2]];
  assert.deepEqual(await uploadPhotos(photos, update, prepare, upload), ["c.jpg", "old", "b.jpg"]);
  assert.equal(attempts.length, 4);
});

test("resized file remains available after failed upload; empty new listing is unchanged", async () => {
  let photo = pending("a");
  const resized = image("a.jpg", "image/jpeg", 4);
  assert.equal(await uploadPhotos([photo], p => { photo = p; }, async () => resized, async () => { throw Error("retry"); }), null);
  assert.equal(photo.file, resized);
  assert.equal(photo.resized, true);
  assert.deepEqual(await uploadPhotos([], () => {}), []);
});
