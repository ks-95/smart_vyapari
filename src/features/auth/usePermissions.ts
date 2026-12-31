import { useAuth } from './AuthProvider';
import { can, type Permission } from '@/lib/permissions';

/** Returns a checker bound to the current user's role. */
export function usePermissions() {
  const { role } = useAuth();
  return {
    role,
    can: (permission: Permission) => can(role, permission),
  };
}
