import { createClient, type SupabaseClient } from '@supabase/supabase-js';
import { env } from './env';

/**
 * Browser Supabase client. Uses ONLY the public anon key; every request is
 * authorised by the user's JWT and enforced by PostgreSQL Row Level Security.
 *
 * Note: the client is intentionally untyped; typed access lives in the feature
 * `api.ts` modules. Run `npx supabase gen types typescript` to generate full
 * database types once a project is linked.
 */
export const supabase: SupabaseClient | null = env
  ? createClient(env.supabaseUrl, env.supabaseAnonKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true },
    })
  : null;

export function getSupabase(): SupabaseClient {
  if (!supabase) throw new Error('Supabase is not configured. Set VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY.');
  return supabase;
}
