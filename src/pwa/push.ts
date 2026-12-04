import type { SupabaseClient } from '@supabase/supabase-js';
import { isStandalone, phoneKind } from './device.ts';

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
  const reg = await navigator.serviceWorker.getRegistration();
  return (await reg?.pushManager.getSubscription()) ?? null;
}

export async function pushState(client: SupabaseClient): Promise<PushState> {
  if (phoneKind(navigator.userAgent) === 'iphone' && !isStandalone(window)) return 'install-first';
  if (!pushSupported()) return 'unsupported';
  if (!(await publicKey(client))) return 'not-set-up';
  if (Notification.permission === 'denied') return 'blocked';
  return (await current()) ? 'on' : 'off';
}

export async function turnPushOn(client: SupabaseClient, accountId: string): Promise<PushState> {
  const key = await publicKey(client);
  if (!key) return 'not-set-up';
  const permission = await Notification.requestPermission();
  if (permission !== 'granted') return permission === 'denied' ? 'blocked' : 'off';
  const reg = await navigator.serviceWorker.ready;
  const sub =
    (await reg.pushManager.getSubscription()) ??
    (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(key) }));
  const json = sub.toJSON();
  const q = await client.from('push_subscriptions').upsert(
    {
      account_id: accountId,
      endpoint: sub.endpoint,
      p256dh: json.keys?.p256dh ?? '',
      auth_key: json.keys?.auth ?? '',
    },
    { onConflict: 'endpoint' },
  );
  if (q.error) throw q.error;
  return 'on';
}

export async function turnPushOff(client: SupabaseClient): Promise<PushState> {
  const sub = await current();
  if (sub) {
    await client.from('push_subscriptions').delete().eq('endpoint', sub.endpoint);
    await sub.unsubscribe();
  }
  return 'off';
}
