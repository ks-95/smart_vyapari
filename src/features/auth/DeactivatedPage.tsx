import { Navigate } from 'react-router-dom';
import { UserX } from 'lucide-react';
import { useAuth } from './AuthProvider';
import { AuthLayout } from './AuthLayout';
import { EmptyState, FullScreenLoader } from '@/components/ui/Primitives';
import { Button } from '@/components/ui/Button';

export function DeactivatedPage() {
  const { initializing, session, membership, membershipLoading, signOut } = useAuth();
  if (initializing || membershipLoading) return <FullScreenLoader />;
  if (!session) return <Navigate to="/login" replace />;
  if (!membership || membership.is_active) return <Navigate to="/" replace />;

  return (
    <AuthLayout title="Account deactivated">
      <EmptyState
        icon={<UserX />}
        title="Your access has been turned off"
        description="Your shop owner has deactivated this account. Contact them if you think this is a mistake."
        action={
          <Button variant="secondary" onClick={() => void signOut()}>
            Sign out
          </Button>
        }
      />
    </AuthLayout>
  );
}
