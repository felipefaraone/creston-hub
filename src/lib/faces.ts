import { useEffect, useState } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';

/* Profile photos (M5). The bucket is private: the app asks for short lived links, many at once,
   and keeps them in memory only (never in the service worker's cache, doc 15 part 4). A link
   lasts ten minutes, so a copied link soon stops working once a photo is down; the app asks
   again two minutes before (fresh review B7). */

export const FACE_BUCKET = 'profile-photos';
const LIFE = 600;
const RENEW = (LIFE - 120) * 1000;

type Entry = { url: string | null; until: number };
const cache = new Map<string, Entry>();
const waiting = new Map<string, ((url: string | null) => void)[]>();
let client: SupabaseClient | null = null;
let timer: ReturnType<typeof setTimeout> | null = null;

export function setFaceClient(c: SupabaseClient | null) {
  client = c;
  cache.clear();
}

/** Forget one path, after her own photo changed. */
export function forgetFace(path: string) {
  cache.delete(path);
}

async function flush() {
  timer = null;
  const paths = [...waiting.keys()];
  const calls = new Map(waiting);
  waiting.clear();
  let urls = new Map<string, string | null>();
  if (client && paths.length) {
    const { data } = await client.storage.from(FACE_BUCKET).createSignedUrls(paths, LIFE);
    urls = new Map((data ?? []).map((d) => [d.path ?? '', d.error ? null : d.signedUrl]));
  }
  const until = Date.now() + RENEW;
  for (const p of paths) {
    const url = urls.get(p) ?? null;
    cache.set(p, { url, until });
    for (const done of calls.get(p) ?? []) done(url);
  }
}

function load(path: string): Promise<string | null> {
  return new Promise((resolve) => {
    waiting.set(path, [...(waiting.get(path) ?? []), resolve]);
    timer ??= setTimeout(() => void flush(), 15);
  });
}

/** The link to show a photo, or null while it loads or when there is none to see. */
export function useFace(path: string | null | undefined): string | null {
  // What is cached shows at once; a link close to expiry is still good for ten minutes, and the
  // effect below fetches a fresh one.
  const cached = path ? (cache.get(path)?.url ?? null) : null;
  const [loaded, setLoaded] = useState<{ path: string; url: string | null } | null>(null);
  useEffect(() => {
    if (!path) return;
    const now = cache.get(path);
    if (now && now.until > Date.now()) return;
    let live = true;
    void load(path).then((url) => live && setLoaded({ path, url }));
    return () => {
      live = false;
    };
  }, [path]);
  if (!path) return null;
  return loaded?.path === path ? loaded.url : cached;
}
