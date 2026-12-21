// Waydocs: the pictures of the library, off the page's thread (the editor's wasm draws there and an encode
// takes seconds on a phone). A module worker of loway.js:
//   { id, op: "avif", bytes, max }  -> AVIF, longest side 1600 px (then 1100, 800) until it fits in `max` bytes
//   { id, op: "open", bytes }       -> an AVIF from Firestore as WebP (PNG where the browser can't write WebP):
//                                       the editor's decoder (the `image` crate) reads no AVIF.
// Answers { id, bytes } or { id, error }. The encoder is Squoosh's libavif build, as jSquash ships it
// (@jsquash/avif 2.1.1, codec/enc, Apache-2.0: avif/LICENSE), single-threaded: the page is not cross-origin isolated.
import factory from "./avif/avif_enc.js";

// @jsquash/avif's meta.js defaultOptions, with the quality and speed below
const BASE = { qualityAlpha: -1, denoiseLevel: 0, tileColsLog2: 0, tileRowsLog2: 0, subsample: 1, chromaDeltaQ: false, sharpness: 0, tune: 0, enableSharpYUV: false, bitDepth: 8, lossless: false };
const STEPS = [[1600, 60], [1100, 52], [800, 45]];
let encoder = null;
const enc = () => (encoder ??= factory({ noInitialRun: true }));

async function bitmap(bytes, type) {
  if (typeof createImageBitmap === "undefined" || typeof OffscreenCanvas === "undefined") throw new Error("sem OffscreenCanvas neste navegador");
  return createImageBitmap(new Blob([bytes], type ? { type } : {}));
}
function pixels(img, side) {
  const k = Math.min(1, side / Math.max(img.width, img.height));
  const c = new OffscreenCanvas(Math.max(1, Math.round(img.width * k)), Math.max(1, Math.round(img.height * k)));
  const g = c.getContext("2d");
  g.drawImage(img, 0, 0, c.width, c.height);
  return g.getImageData(0, 0, c.width, c.height);
}

async function toAvif(bytes, max) {
  const [m, img] = await Promise.all([enc(), bitmap(bytes)]);
  try {
    let out = null;
    for (const [side, quality] of STEPS) {
      const px = pixels(img, side);
      const r = m.encode(new Uint8Array(px.data.buffer), px.width, px.height, { ...BASE, quality, speed: 7 });
      if (!r) throw new Error("o codificador AVIF falhou");
      out = new Uint8Array(r);
      if (out.length <= max) break;
    }
    return out;
  } finally { img.close?.(); }
}

async function open(bytes) {
  const img = await bitmap(bytes, "image/avif");
  try {
    const c = new OffscreenCanvas(img.width, img.height);
    c.getContext("2d").drawImage(img, 0, 0);
    let blob = await c.convertToBlob({ type: "image/webp", quality: 0.92 });
    if (blob.type !== "image/webp") blob = await c.convertToBlob({ type: "image/png" }); // Safari writes no WebP
    return new Uint8Array(await blob.arrayBuffer());
  } finally { img.close?.(); }
}

onmessage = async ({ data: { id, op, bytes, max } }) => {
  try {
    const out = op === "avif" ? await toAvif(bytes, max) : await open(bytes);
    postMessage({ id, bytes: out }, [out.buffer]);
  } catch (e) { postMessage({ id, error: String(e?.message || e) }); }
};
