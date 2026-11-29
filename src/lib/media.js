// Photo and logo uploads to Supabase Storage (public "media" bucket, one folder per stylist).
// Images are shrunk in the browser first, so a phone photo of 5 MB becomes about 200 KB.
import { supabase } from "./supabase";

const BUCKET = "media";

function loadImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file), img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new Error("That file isn't a photo we can read. Try a JPG or PNG.")); };
    img.src = url;
  });
}
const toBlob = (canvas, type, q) => new Promise(r => canvas.toBlob(r, type, q));

// Longest side at most `max` pixels. Logos keep transparency (PNG); photos become JPG.
export async function shrink(file, { max = 1600, png = false } = {}) {
  const img = await loadImage(file);
  const k = Math.min(1, max / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement("canvas");
  c.width = Math.round(img.naturalWidth * k); c.height = Math.round(img.naturalHeight * k);
  const g = c.getContext("2d");
  if (!png) { g.fillStyle = "#ffffff"; g.fillRect(0, 0, c.width, c.height); }
  g.drawImage(img, 0, 0, c.width, c.height);
  return toBlob(c, png ? "image/png" : "image/jpeg", 0.85);
}

// Square app icons (180, 192, 512) made from the logo, centred on a plain background.
export async function iconsFromLogo(file, background = "#ffffff") {
  const img = await loadImage(file);
  const out = {};
  for (const size of [180, 192, 512]) {
    const c = document.createElement("canvas"); c.width = c.height = size;
    const g = c.getContext("2d");
    g.fillStyle = background; g.fillRect(0, 0, size, size);
    const box = size * 0.72, k = Math.min(box / img.naturalWidth, box / img.naturalHeight);
    const w = img.naturalWidth * k, h = img.naturalHeight * k;
    g.drawImage(img, (size - w) / 2, (size - h) / 2, w, h);
    out[size] = await toBlob(c, "image/png");
  }
  return out;
}

export async function upload(stylistId, name, blob) {
  const path = `${stylistId}/${name}`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: blob.type, upsert: true, cacheControl: "31536000" });
  if (error) throw new Error(/bucket/i.test(error.message) ? "Photo uploads aren't switched on yet. Ask Lane AI to run the latest database update." : error.message);
  return supabase.storage.from(BUCKET).getPublicUrl(path).data.publicUrl;
}

// Deletes a file we uploaded earlier (ignores pictures that live elsewhere, such as /stylists/...).
export async function removeUpload(url) {
  const m = String(url || "").match(/\/storage\/v1\/object\/public\/media\/(.+)$/);
  if (m) await supabase.storage.from(BUCKET).remove([decodeURIComponent(m[1])]).catch(() => {});
}

export const stamp = () => Date.now().toString(36);
