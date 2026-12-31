import type { MemberRole } from '@/types/domain';

/**
 * Frontend permission map. Mirrors the backend rules (RLS policies and RPC
 * role checks), which remain the real enforcement layer. The UI uses this to
 * hide or disable actions a user is not allowed to perform.
 */
export const PERMISSIONS = {
  'shop.manage': ['owner'],
  'employees.manage': ['owner'],
  'catalog.manage': ['owner', 'manager'],
  'manufacturers.create': ['owner', 'manager', 'staff'],
  'manufacturers.manage': ['owner', 'manager'],
  'products.create': ['owner', 'manager', 'staff'],
  'prices.edit': ['owner', 'manager'],
  'labels.print': ['owner', 'manager', 'staff'],
  'stock.move': ['owner', 'manager', 'staff'],
  'stock.adjust': ['owner', 'manager'],
  'reports.view': ['owner', 'manager'],
  'valuation.view': ['owner', 'manager'],
  'audit.view': ['owner', 'manager'],
} as const satisfies Record<string, readonly MemberRole[]>;

export type Permission = keyof typeof PERMISSIONS;

export function can(role: MemberRole | null | undefined, permission: Permission): boolean {
  if (!role) return false;
  return (PERMISSIONS[permission] as readonly MemberRole[]).includes(role);
}

export const ROLE_LABELS: Record<MemberRole, string> = {
  owner: 'Owner',
  manager: 'Manager',
  staff: 'Staff',
};

export const ROLE_DESCRIPTIONS: Record<MemberRole, string> = {
  owner: 'Full access, including employees and shop settings.',
  manager: 'Inventory, purchases, sales, reports and audit history.',
  staff: 'Stock entry, scanning and day-to-day stock operations.',
};
