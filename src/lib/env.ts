/**
 * Public runtime configuration. Only VITE_* variables are exposed to the
 * browser bundle, and only public values (URL + anon key) may be placed there.
 */
export interface AppEnv {
  supabaseUrl: string;
  supabaseAnonKey: string;
}

export function readEnv(source: Record<string, string | undefined> = import.meta.env): AppEnv | null {
  const supabaseUrl = source.VITE_SUPABASE_URL?.trim();
  const supabaseAnonKey = source.VITE_SUPABASE_ANON_KEY?.trim();
  if (!supabaseUrl || !supabaseAnonKey) return null;
  if (supabaseUrl.includes('your-project-ref') || supabaseAnonKey.includes('your-public-anon-key')) return null;
  return { supabaseUrl, supabaseAnonKey };
}

export const env = readEnv();
export const isConfigured = env !== null;
