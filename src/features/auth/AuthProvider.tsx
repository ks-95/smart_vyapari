import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { getSupabase } from '@/lib/supabase';
import type { Membership, MemberRole, Profile, Shop } from '@/types/domain';

interface SignUpInput {
  fullName: string;
  email: string;
  password: string;
}

export interface AuthContextValue {
  session: Session | null;
  user: User | null;
  /** True until the stored session has been restored. */
  initializing: boolean;
  profile: Profile | null;
  membership: Membership | null;
  /** True while the membership/profile for the signed-in user is loading. */
  membershipLoading: boolean;
  membershipError: Error | null;
  role: MemberRole | null;
  shop: Shop | null;
  signIn: (email: string, password: string) => Promise<void>;
  signUp: (input: SignUpInput) => Promise<{ needsEmailConfirmation: boolean }>;
  signOut: () => Promise<void>;
  refreshAccount: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export const accountKeys = {
  membership: (userId: string | undefined) => ['membership', userId] as const,
  profile: (userId: string | undefined) => ['profile', userId] as const,
};

async function fetchMembership(userId: string): Promise<Membership | null> {
  const { data, error } = await getSupabase()
    .from('shop_members')
    .select('id, shop_id, user_id, role, is_active, shop:shops(*)')
    .eq('user_id', userId)
    .maybeSingle();
  if (error) throw error;
  return (data as unknown as Membership) ?? null;
}

async function fetchProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await getSupabase().from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) throw error;
  return (data as Profile) ?? null;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const supabase = getSupabase();
  const queryClient = useQueryClient();
  const [session, setSession] = useState<Session | null>(null);
  const [initializing, setInitializing] = useState(true);

  useEffect(() => {
    let mounted = true;
    supabase.auth.getSession().then(({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      setInitializing(false);
    });
    // Keep this callback synchronous (supabase-js recommendation).
    const { data: sub } = supabase.auth.onAuthStateChange((_event, newSession) => {
      setSession(newSession);
    });
    return () => {
      mounted = false;
      sub.subscription.unsubscribe();
    };
  }, [supabase]);

  const userId = session?.user.id;

  const membershipQuery = useQuery({
    queryKey: accountKeys.membership(userId),
    queryFn: () => fetchMembership(userId!),
    enabled: Boolean(userId),
    staleTime: 60_000,
  });

  const profileQuery = useQuery({
    queryKey: accountKeys.profile(userId),
    queryFn: () => fetchProfile(userId!),
    enabled: Boolean(userId),
    staleTime: 60_000,
  });

  const signIn = useCallback(
    async (email: string, password: string) => {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) throw error;
      // Server records the login against auth.uid(); failures must not block sign-in.
      void supabase.rpc('log_login').then(({ error: logErr }) => {
        if (logErr) console.warn('Login audit failed', logErr.message);
      });
    },
    [supabase],
  );

  const signUp = useCallback(
    async ({ fullName, email, password }: SignUpInput) => {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: {
          data: { full_name: fullName },
          emailRedirectTo: `${window.location.origin}/setup-shop`,
        },
      });
      if (error) throw error;
      return { needsEmailConfirmation: !data.session };
    },
    [supabase],
  );

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    queryClient.clear();
  }, [supabase, queryClient]);

  const refreshAccount = useCallback(async () => {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: accountKeys.membership(userId) }),
      queryClient.invalidateQueries({ queryKey: accountKeys.profile(userId) }),
    ]);
  }, [queryClient, userId]);

  const value = useMemo<AuthContextValue>(() => {
    const membership = membershipQuery.data ?? null;
    const active = membership?.is_active ? membership : null;
    return {
      session,
      user: session?.user ?? null,
      initializing,
      profile: profileQuery.data ?? null,
      membership,
      membershipLoading: Boolean(userId) && (membershipQuery.isPending || profileQuery.isPending),
      membershipError: (membershipQuery.error as Error | null) ?? null,
      role: active?.role ?? null,
      shop: active?.shop ?? null,
      signIn,
      signUp,
      signOut,
      refreshAccount,
    };
  }, [
    session,
    initializing,
    userId,
    membershipQuery.data,
    membershipQuery.isPending,
    membershipQuery.error,
    profileQuery.data,
    profileQuery.isPending,
    signIn,
    signUp,
    signOut,
    refreshAccount,
  ]);

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside <AuthProvider>');
  return ctx;
}
