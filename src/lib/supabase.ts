import { createClient, type SupabaseClient } from '@supabase/supabase-js';

// The browser talks to Supabase directly with the publishable key and the signed in session.
// Both values are public by design: Row Level Security decides what they can reach (doc 13, 14).
// They come from the build settings in Cloudflare, never from the repository.
const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const supabase: SupabaseClient | null =
  url && key
    ? createClient(url, key, {
        auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true, flowType: 'pkce' },
      })
    : null;
