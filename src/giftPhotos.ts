import { useEffect, useState } from 'react';
import { supabase } from './supabase';

// Photos of presents for the thank-you list: shrinking them on the phone,
// storing them privately, and asking the server what the present is.

const BUCKET = 'gift-photos';
/** Longest side in pixels: sharp enough to read a box, small enough for slow Wi-Fi. */
const MAX_SIDE = 1024;

export interface Shrunk { blob: Blob; base64: string }

function loadImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Boxy can't open that picture. Try taking a new one."));
    img.src = src;
  });
}

/** Turns a phone photo (often 5 MB or more) into a small JPEG, the right way up and without its location. */
export async function shrink(file: Blob): Promise<Shrunk> {
  const url = URL.createObjectURL(file);
  try {
    const img = await loadImage(url);
    const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
    canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#FFFFFF';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL('image/jpeg', 0.82);
    const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.82));
    if (!blob || !dataUrl.startsWith('data:image/jpeg')) throw new Error("Boxy can't use that picture. Try taking a new one.");
    return { blob, base64: dataUrl.slice(dataUrl.indexOf(',') + 1) };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function randomName(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

export async function uploadPhoto(familyId: string, uid: string, blob: Blob): Promise<string> {
  const path = `${familyId}/${uid}/${randomName()}.jpg`;
  const { error } = await supabase.storage.from(BUCKET).upload(path, blob, { contentType: 'image/jpeg' });
  if (error) throw new Error("The photo didn't upload. Check your connection and try again.");
  return path;
}

export async function removePhoto(path: string) {
  await supabase.storage.from(BUCKET).remove([path]);
}

// ---------- showing photos (private, so each needs a short-lived link) ----------

const LINK_SECONDS = 3600;
const links = new Map<string, { url: string; until: number }>();

/** Links for these photos, filled in as they arrive. */
export function usePhotoUrls(paths: (string | null)[]): Record<string, string> {
  const wanted = [...new Set(paths.filter((p): p is string => !!p))].sort();
  const key = wanted.join('|');
  const [, redraw] = useState(0);
  useEffect(() => {
    const missing = wanted.filter((p) => (links.get(p)?.until ?? 0) < Date.now());
    if (!missing.length) return;
    let live = true;
    supabase.storage.from(BUCKET).createSignedUrls(missing, LINK_SECONDS).then(({ data }) => {
      for (const d of data ?? []) {
        if (d.path && d.signedUrl) links.set(d.path, { url: d.signedUrl, until: Date.now() + (LINK_SECONDS - 300) * 1000 });
      }
      if (live) redraw((n) => n + 1);
    });
    return () => { live = false; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  return Object.fromEntries(wanted.flatMap((p) => (links.has(p) ? [[p, links.get(p)!.url]] : [])));
}

// ---------- naming ----------

export type NameResult = { name: string } | { reason: 'off' | 'limit' | 'unsure' | 'busy' };

/** Is photo naming switched on? (It needs a key on the server.) */
export async function namingOn(): Promise<boolean> {
  const { data } = await supabase.functions.invoke('name-gift', { body: { action: 'status' } });
  return data?.on === true;
}

/** What's in this photo? Never throws: without an answer the parent just types a name. */
export async function nameFromPhoto(base64: string): Promise<NameResult> {
  const { data, error } = await supabase.functions.invoke('name-gift', { body: { image: base64 } });
  if (error || !data) return { reason: 'busy' };
  return data.name ? { name: data.name } : { reason: data.reason ?? 'busy' };
}

/** The same, for a photo that's already saved. */
export async function nameSavedPhoto(path: string): Promise<NameResult> {
  const { data } = await supabase.storage.from(BUCKET).download(path);
  if (!data) return { reason: 'busy' };
  try {
    return await nameFromPhoto((await shrink(data)).base64);
  } catch {
    return { reason: 'unsure' };
  }
}
