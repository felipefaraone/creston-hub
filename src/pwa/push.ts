import type { SupabaseClient } from '@supabase/supabase-js';
import { appleNeedsHomeScreen, isStandalone } from './device.ts';

/* Push on this phone (M5). She turns it on herself from Profile; the browser asks her once.
   On iPhone, push reaches only the app added to the home screen (M1 step 5), so there the switch
   appears only inside the installed app. The subscription row holds the push address and its two
   keys, nothing about the device (doc 05). */

export type PushState = 'unsupported' | 'install-first' | 'not-set-up' | 'blocked' | 'on' | 'off';

const KEY = 'push.vapid_public_key';

export function pushSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    'serviceWorker' in navigator &&
    'PushManager' in window &&
    'Notification' in window
  );
}

async function publicKey(client: SupabaseClient): Promise<string> {
  const q = await client.from('settings').select('value').eq('key', KEY).maybeSingle();
  return typeof q.data?.value === 'string' ? q.data.value : '';
}

function keyBytes(base64url: string): Uint8Array<ArrayBuffer> {
  const pad = '='.repeat((4 - (base64url.length % 4)) % 4);
  const raw = atob((base64url + pad).replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(new ArrayBuffer(raw.length));
  for (let i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}

async function current(): Promise<PushSubscription | null> {
  if (!pushSupported()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Made with the key in force now? After the keys are replaced, an old subscription is refused. */
function sameKey(sub: PushSubscription, key: string): boolean {
  const had = sub.options.applicationServerKey;
  if (!had) return false;
  const a = new Uint8Array(had);
  const b = keyBytes(key);
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

export async function pushState(client: SupabaseClient): Promise<PushState> {
  if (appleNeedsHomeScreen(navigator.userAgent, navigator.maxTouchPoints) && !isStandalone(window))
    return 'install-first';
  if (!pushSupported()) return 'unsupported';
  const key = await publicKey(client);
  if (!key) return 'not-set-up';
  if (Notification.permission === 'denied') return 'blocked';
  const sub = await current();
  if (!sub || !sameKey(sub, key)) return 'off';
  // On only if this phone is registered to her: after someone else signed in here, it is not.
  const mine = await client
    .from('push_subscriptions')
    .select('id')
    .eq('endpoint', sub.endpoint)
    .maybeSingle();
  return mine.data ? 'on' : 'off';
}

export async function turnPushOn(client: SupabaseClient): Promise<PushState> {
  const key = await publicKey(client);
  if (!key) return 'not-set-up';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const reg = await navigator.serviceWorker.ready;
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, key)) {
    await sub.unsubscribe();
    sub = null;
  }
  sub ??= await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) });
  const json = sub.toJSON();
  const q = await client.rpc('register_my_device', {
    endpoint: sub.endpoint,
    p256dh: json.keys?.p256dh ?? '',
    auth_key: json.keys?.auth ?? '',
  });
  if (q.error) throw q.error;
  return 'on';
}

/** Off on this phone: her row goes, and the browser forgets the subscription. Also on sign out. */
export async function turnPushOff(client: SupabaseClient): Promise<PushState> {
  const sub = await current();
  if (sub) {
    await client.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  }
  return 'off';
}
