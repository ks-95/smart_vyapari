import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { KeyRound, RefreshCw, UserCheck, UserPlus, UserX, Users } from 'lucide-react';
import {
  createEmployee,
  listEmployees,
  resetEmployeePassword,
  setEmployeeActive,
  setEmployeeRole,
} from './api';
import { addEmployeeSchema, resetPasswordSchema, type AddEmployeeInput, type ResetPasswordInput } from '@/lib/validation';
import { ROLE_DESCRIPTIONS, ROLE_LABELS } from '@/lib/permissions';
import { formatDate } from '@/lib/format';
import { toUserMessage } from '@/lib/errors';
import { generatePassword, initials } from '@/lib/utils';
import type { EmployeeRow, MemberRole } from '@/types/domain';
import { Alert, Badge, Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Primitives';
import { Button } from '@/components/ui/Button';
import { ConfirmDialog, Dialog } from '@/components/ui/Dialog';
import { Field, Input, Select } from '@/components/ui/Form';
import { PasswordInput } from '@/components/ui/PasswordInput';

const employeesKey = ['employees'] as const;

export function EmployeesPage() {
  const queryClient = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [statusTarget, setStatusTarget] = useState<EmployeeRow | null>(null);
  const [passwordTarget, setPasswordTarget] = useState<EmployeeRow | null>(null);

  const query = useQuery({ queryKey: employeesKey, queryFn: listEmployees });

  const roleMutation = useMutation({
    mutationFn: ({ id, role }: { id: string; role: Exclude<MemberRole, 'owner'> }) => setEmployeeRole(id, role),
    onSuccess: () => {
      toast.success('Role updated');
      void queryClient.invalidateQueries({ queryKey: employeesKey });
    },
    onError: (err) => toast.error(toUserMessage(err)),
  });

  const statusMutation = useMutation({
    mutationFn: (emp: EmployeeRow) => setEmployeeActive(emp.id, !emp.is_active),
    onSuccess: (res, emp) => {
      if (res.warning) toast.warning(res.warning);
      else toast.success(emp.is_active ? 'Employee deactivated' : 'Employee reactivated');
      setStatusTarget(null);
      void queryClient.invalidateQueries({ queryKey: employeesKey });
    },
    onError: (err) => toast.error(toUserMessage(err)),
  });

  const employees = query.data ?? [];

  return (
    <div>
      <PageHeader
        title="Employees"
        description="Add staff and managers, change their roles, or turn off access."
        actions={
          <Button onClick={() => setAddOpen(true)}>
            <UserPlus aria-hidden />
            Add employee
          </Button>
        }
      />

      {query.isError && (
        <Alert tone="danger" title="Could not load employees" className="mb-4">
          {toUserMessage(query.error)}
        </Alert>
      )}

      <Card>
        {query.isPending ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : employees.length === 0 ? (
          <EmptyState
            icon={<Users />}
            title="No team members yet"
            description="Add managers or staff so they can sign in with their own account."
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {employees.map((emp) => {
              const name = emp.profile?.full_name ?? 'Employee';
              const isOwner = emp.role === 'owner';
              return (
                <li key={emp.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                  <div className="flex min-w-0 items-center gap-3">
                    <div
                      className={`flex size-10 shrink-0 items-center justify-center rounded-full text-xs font-bold ${
                        emp.is_active ? 'bg-brand-100 text-brand-800' : 'bg-slate-200 text-slate-500'
                      }`}
                    >
                      {initials(name)}
                    </div>
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <p className="truncate font-semibold text-slate-900">{name}</p>
                        <Badge tone={isOwner ? 'brand' : emp.role === 'manager' ? 'info' : 'neutral'}>
                          {ROLE_LABELS[emp.role]}
                        </Badge>
                        {!emp.is_active && <Badge tone="danger">Inactive</Badge>}
                      </div>
                      <p className="truncate text-sm text-slate-500">
                        {emp.profile?.email ?? '—'}
                        {emp.profile?.phone ? ` · ${emp.profile.phone}` : ''}
                      </p>
                      <p className="text-xs text-slate-400">Added {formatDate(emp.created_at)}</p>
                    </div>
                  </div>

                  {!isOwner && (
                    <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                      <Select
                        aria-label={`Role for ${name}`}
                        className="h-9 w-32 text-sm"
                        value={emp.role}
                        disabled={roleMutation.isPending}
                        onChange={(e) =>
                          roleMutation.mutate({ id: emp.id, role: e.target.value as 'manager' | 'staff' })
                        }
                      >
                        <option value="staff">Staff</option>
                        <option value="manager">Manager</option>
                      </Select>
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => setPasswordTarget(emp)}
                        aria-label={`Reset password for ${name}`}
                      >
                        <KeyRound aria-hidden />
                        Password
                      </Button>
                      <Button
                        variant={emp.is_active ? 'danger-outline' : 'secondary'}
                        size="sm"
                        onClick={() => setStatusTarget(emp)}
                      >
                        {emp.is_active ? (
                          <>
                            <UserX aria-hidden />
                            Deactivate
                          </>
                        ) : (
                          <>
                            <UserCheck aria-hidden />
                            Activate
                          </>
                        )}
                      </Button>
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <AddEmployeeDialog
        open={addOpen}
        onOpenChange={setAddOpen}
        onCreated={() => void queryClient.invalidateQueries({ queryKey: employeesKey })}
      />

      <ResetPasswordDialog employee={passwordTarget} onClose={() => setPasswordTarget(null)} />

      <ConfirmDialog
        open={Boolean(statusTarget)}
        onOpenChange={(o) => !o && setStatusTarget(null)}
        title={statusTarget?.is_active ? 'Deactivate employee?' : 'Reactivate employee?'}
        description={
          statusTarget?.is_active ? (
            <>
              <strong>{statusTarget.profile?.full_name}</strong> will lose access to your shop immediately and
              won&apos;t be able to sign in. Their past stock history will be kept.
            </>
          ) : (
            <>
              <strong>{statusTarget?.profile?.full_name}</strong> will be able to sign in again with their
              previous role ({statusTarget ? ROLE_LABELS[statusTarget.role] : ''}).
            </>
          )
        }
        confirmLabel={statusTarget?.is_active ? 'Deactivate' : 'Reactivate'}
        tone={statusTarget?.is_active ? 'danger' : 'primary'}
        loading={statusMutation.isPending}
        onConfirm={() => statusTarget && statusMutation.mutate(statusTarget)}
      />
    </div>
  );
}

function AddEmployeeDialog({
  open,
  onOpenChange,
  onCreated,
}: {
  open: boolean;
  onOpenChange: (o: boolean) => void;
  onCreated: () => void;
}) {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    watch,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<AddEmployeeInput>({
    resolver: zodResolver(addEmployeeSchema),
    defaultValues: { role: 'staff', full_name: '', email: '', phone: '', password: '' },
  });

  const selectedRole = watch('role');

  const close = () => {
    setServerError(null);
    reset();
    onOpenChange(false);
  };

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await createEmployee(values);
      toast.success(`${values.full_name} added`);
      onCreated();
      close();
    } catch (err) {
      setServerError(toUserMessage(err));
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => (o ? onOpenChange(true) : close())}
      title="Add employee"
      description="Share the email and password with your employee so they can sign in."
      busy={isSubmitting}
      footer={
        <>
          <Button variant="secondary" onClick={close} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="add-employee-form" loading={isSubmitting}>
            Create employee
          </Button>
        </>
      }
    >
      <form id="add-employee-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        {serverError && <Alert tone="danger">{serverError}</Alert>}
        <Field label="Full name" error={errors.full_name?.message} required>
          {(p) => <Input {...p} {...register('full_name')} />}
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Email" error={errors.email?.message} required>
            {(p) => <Input {...p} type="email" inputMode="email" {...register('email')} />}
          </Field>
          <Field label="Phone" error={errors.phone?.message}>
            {(p) => <Input {...p} type="tel" inputMode="tel" {...register('phone')} />}
          </Field>
        </div>
        <Field
          label="Role"
          error={errors.role?.message}
          hint={selectedRole ? ROLE_DESCRIPTIONS[selectedRole] : undefined}
          required
        >
          {(p) => (
            <Select {...p} {...register('role')}>
              <option value="staff">Staff</option>
              <option value="manager">Manager</option>
            </Select>
          )}
        </Field>
        <Field label="Temporary password" error={errors.password?.message} hint="At least 8 characters" required>
          {(p) => (
            <div className="flex gap-2">
              <div className="flex-1">
                <PasswordInput {...p} {...register('password')} />
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setValue('password', generatePassword(), { shouldValidate: true })}
              >
                <RefreshCw aria-hidden />
                Generate
              </Button>
            </div>
          )}
        </Field>
      </form>
    </Dialog>
  );
}

function ResetPasswordDialog({ employee, onClose }: { employee: EmployeeRow | null; onClose: () => void }) {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    setValue,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ResetPasswordInput>({
    resolver: zodResolver(resetPasswordSchema),
    defaultValues: { password: '' },
  });

  const handleClose = () => {
    setServerError(null);
    reset();
    onClose();
  };

  const onSubmit = handleSubmit(async ({ password }) => {
    if (!employee) return;
    setServerError(null);
    try {
      await resetEmployeePassword(employee.id, password);
      toast.success('Password updated');
      handleClose();
    } catch (err) {
      setServerError(toUserMessage(err));
    }
  });

  return (
    <Dialog
      open={Boolean(employee)}
      onOpenChange={(o) => !o && handleClose()}
      title="Reset password"
      description={employee ? `Set a new password for ${employee.profile?.full_name ?? 'this employee'}.` : undefined}
      size="sm"
      busy={isSubmitting}
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="reset-password-form" loading={isSubmitting}>
            Save password
          </Button>
        </>
      }
    >
      <form id="reset-password-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        {serverError && <Alert tone="danger">{serverError}</Alert>}
        <Field label="New password" error={errors.password?.message} required>
          {(p) => (
            <div className="flex gap-2">
              <div className="flex-1">
                <PasswordInput {...p} {...register('password')} />
              </div>
              <Button
                type="button"
                variant="secondary"
                onClick={() => setValue('password', generatePassword(), { shouldValidate: true })}
              >
                Generate
              </Button>
            </div>
          )}
        </Field>
      </form>
    </Dialog>
  );
}
