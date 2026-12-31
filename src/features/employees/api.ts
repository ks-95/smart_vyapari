import { getSupabase } from '@/lib/supabase';
import { edgeFunctionError } from '@/lib/errors';
import type { EmployeeRow, MemberRole } from '@/types/domain';
import type { AddEmployeeInput } from '@/lib/validation';
import { emptyToNull } from '@/lib/validation';

export async function listEmployees(): Promise<EmployeeRow[]> {
  const { data, error } = await getSupabase()
    .from('shop_members')
    .select('id, user_id, role, is_active, created_at, deactivated_at, profile:profiles(full_name, email, phone)')
    .order('created_at', { ascending: true });
  if (error) throw error;
  return (data as unknown as EmployeeRow[]) ?? [];
}

export async function createEmployee(input: AddEmployeeInput): Promise<void> {
  const { error } = await getSupabase().functions.invoke('manage-employee', {
    body: {
      action: 'create',
      full_name: input.full_name,
      email: input.email,
      phone: emptyToNull(input.phone),
      role: input.role,
      password: input.password,
    },
  });
  if (error) throw new Error(await edgeFunctionError(error));
}

export async function setEmployeeActive(memberId: string, active: boolean): Promise<{ warning: string | null }> {
  const { data, error } = await getSupabase().functions.invoke('manage-employee', {
    body: { action: 'set_active', member_id: memberId, active },
  });
  if (error) throw new Error(await edgeFunctionError(error));
  return { warning: (data as { warning?: string | null } | null)?.warning ?? null };
}

export async function setEmployeeRole(memberId: string, role: Exclude<MemberRole, 'owner'>): Promise<void> {
  const { error } = await getSupabase().rpc('set_member_role', {
    p_member_id: memberId,
    p_role: role,
  });
  if (error) throw error;
}

export async function resetEmployeePassword(memberId: string, password: string): Promise<void> {
  const { error } = await getSupabase().functions.invoke('manage-employee', {
    body: { action: 'reset_password', member_id: memberId, password },
  });
  if (error) throw new Error(await edgeFunctionError(error));
}
