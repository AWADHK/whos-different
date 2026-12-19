import { createClient, type SupabaseClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const key = import.meta.env.VITE_SUPABASE_ANON_KEY as string | undefined;

export const isConfigured = Boolean(url && key && !url.includes('YOUR-PROJECT'));

// the session is kept in localStorage, so a refresh or a dropped
// connection comes back as the same player
export const supabase: SupabaseClient = createClient(url ?? 'http://localhost', key ?? 'missing', {
  auth: { persistSession: true, autoRefreshToken: true, storageKey: 'wd-auth' },
  realtime: { params: { eventsPerSecond: 20 } },
});

let sessionPromise: Promise<string> | null = null;

// guests play with Supabase anonymous sign-in, no email needed
export function ensureSession(): Promise<string> {
  if (!sessionPromise) {
    sessionPromise = (async () => {
      const { data } = await supabase.auth.getSession();
      if (data.session?.user) return data.session.user.id;
      const res = await supabase.auth.signInAnonymously();
      if (res.error || !res.data.user) throw new Error(res.error?.message ?? 'AUTH_FAILED');
      return res.data.user.id;
    })().catch((e) => {
      sessionPromise = null;
      throw e;
    });
  }
  return sessionPromise;
}
