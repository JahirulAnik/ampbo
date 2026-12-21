import { createClient } from '@supabase/supabase-js';
import { SITE } from '../site';
// Loaded only when someone logs in or is logged in, so the app stays quick for everyone else.

export function makeClient(storageKey: string) {
  return createClient(SITE.supabase.url, SITE.supabase.key, {
    auth: {
      // The login comes back as ?code=… (not in the #hash, which the app uses for its pages).
      flowType: 'pkce',
      detectSessionInUrl: true,
      persistSession: true,
      autoRefreshToken: true,
      storageKey,
    },
  });
}

export type Client = ReturnType<typeof makeClient>;
