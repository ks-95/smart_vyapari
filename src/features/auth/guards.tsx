import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { ShieldAlert } from 'lucide-react';
import { useAuth } from './AuthProvider';
import { can, type Permission } from '@/lib/permissions';
import { Alert, EmptyState, FullScreenLoader } from '@/components/ui/Primitives';
import { Button } from '@/components/ui/Button';
import { toUserMessage } from '@/lib/errors';

/**
 * Route gates. These only improve UX; the database enforces every rule.
 *
 *   PublicOnly        – login/register; signed-in users are redirected away
 *   RequireNoShop     – shop setup; only for signed-in users without a shop
 *   RequireActiveMember – the main app
 *   RequirePermission – role-restricted pages
 */

function AccountLoadError({ error }: { error: Error }) {
  const { signOut, refreshAccount } = useAuth();
  return (
    <div className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-4 p-6">
      <Alert tone="danger" title="Could not load your account">
        {toUserMessage(error)}
      </Alert>
      <div className="flex gap-2">
        <Button onClick={() => void refreshAccount()}>Try again</Button>
        <Button variant="secondary" onClick={() => void signOut()}>
          Sign out
        </Button>
      </div>
    </div>
  );
}

export function PublicOnly() {
  const { initializing, session, membershipLoading } = useAuth();
  if (initializing || (session && membershipLoading)) return <FullScreenLoader />;
  if (session) return <Navigate to="/" replace />;
  return <Outlet />;
}

export function RequireNoShop() {
  const { initializing, session, membership, membershipLoading, membershipError } = useAuth();
  if (initializing || membershipLoading) return <FullScreenLoader />;
  if (!session) return <Navigate to="/login" replace />;
  if (membershipError) return <AccountLoadError error={membershipError} />;
  if (membership) return <Navigate to="/" replace />;
  return <Outlet />;
}

export function RequireActiveMember() {
  const { initializing, session, membership, membershipLoading, membershipError } = useAuth();
  const location = useLocation();
  if (initializing || membershipLoading) return <FullScreenLoader message="Loading your shop…" />;
  if (!session) return <Navigate to="/login" replace state={{ from: location.pathname }} />;
  if (membershipError) return <AccountLoadError error={membershipError} />;
  if (!membership) return <Navigate to="/setup-shop" replace />;
  if (!membership.is_active) return <Navigate to="/deactivated" replace />;
  return <Outlet />;
}

export function RequirePermission({ permission, children }: { permission: Permission; children: ReactNode }) {
  const { role } = useAuth();
  if (!can(role, permission)) {
    return (
      <EmptyState
        icon={<ShieldAlert />}
        title="You don't have access to this page"
        description="Ask your shop owner if you need access."
      />
    );
  }
  return <>{children}</>;
}
