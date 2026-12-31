import { useMemo, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { z } from 'zod';
import { Factory, Pencil, Plus, Power, Search } from 'lucide-react';
import {
  catalogKeys,
  createManufacturer,
  listManufacturers,
  updateManufacturer,
} from '@/features/catalog/api';
import { usePermissions } from '@/features/auth/usePermissions';
import { emptyToNull, PHONE_RE } from '@/lib/validation';
import { toUserMessage } from '@/lib/errors';
import { formatDate } from '@/lib/format';
import type { Manufacturer } from '@/types/catalog';
import { Alert, Badge, Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Primitives';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field, Input } from '@/components/ui/Form';

const manufacturerSchema = z.object({
  name: z.string().trim().min(1, 'Enter the manufacturer name').max(120),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || PHONE_RE.test(v), 'Enter a valid phone number'),
  notes: z.string().trim().max(500, 'Notes must be at most 500 characters').optional().or(z.literal('')),
});
type ManufacturerForm = z.infer<typeof manufacturerSchema>;

export function ManufacturersPage() {
  const queryClient = useQueryClient();
  const { can } = usePermissions();
  const canManage = can('manufacturers.manage');

  const [search, setSearch] = useState('');
  const [showInactive, setShowInactive] = useState(false);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState<Manufacturer | null>(null);

  const query = useQuery({ queryKey: catalogKeys.manufacturers, queryFn: listManufacturers });

  const toggleMutation = useMutation({
    mutationFn: (m: Manufacturer) => updateManufacturer(m.id, { is_active: !m.is_active }),
    onSuccess: (_res, m) => {
      toast.success(m.is_active ? `${m.name} hidden` : `${m.name} restored`);
      void queryClient.invalidateQueries({ queryKey: catalogKeys.manufacturers });
    },
    onError: (err) => toast.error(toUserMessage(err)),
  });

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (query.data ?? []).filter((m) => {
      if (!showInactive && !m.is_active) return false;
      if (!q) return true;
      return (
        m.name.toLowerCase().includes(q) ||
        (m.phone?.toLowerCase().includes(q) ?? false) ||
        (m.notes?.toLowerCase().includes(q) ?? false)
      );
    });
  }, [query.data, search, showInactive]);

  const openAdd = () => {
    setEditing(null);
    setDialogOpen(true);
  };
  const openEdit = (m: Manufacturer) => {
    setEditing(m);
    setDialogOpen(true);
  };

  return (
    <div>
      <PageHeader
        title="Manufacturers"
        description="Suppliers and brands your shop buys products from. One product can have multiple manufacturers."
        actions={
          <Button onClick={openAdd}>
            <Plus aria-hidden />
            Add manufacturer
          </Button>
        }
      />

      {query.isError && (
        <Alert tone="danger" title="Could not load manufacturers" className="mb-4">
          {toUserMessage(query.error)}
        </Alert>
      )}

      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-sm">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search manufacturers by name or phone…"
            className="pl-9"
            aria-label="Search manufacturers"
          />
        </div>
        <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-600">
          <input
            type="checkbox"
            className="size-4 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
            checked={showInactive}
            onChange={(e) => setShowInactive(e.target.checked)}
          />
          Show inactive
        </label>
      </div>

      <Card>
        {query.isPending ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : filtered.length === 0 ? (
          <EmptyState
            icon={<Factory />}
            title={search ? 'No matching manufacturers' : 'No manufacturers yet'}
            description={
              search
                ? 'Try a different search term or add a new manufacturer.'
                : 'Add the suppliers or brands you buy from. You can also add them while entering stock.'
            }
            action={
              !search ? (
                <Button onClick={openAdd}>
                  <Plus aria-hidden />
                  Add first manufacturer
                </Button>
              ) : undefined
            }
          />
        ) : (
          <ul className="divide-y divide-slate-100">
            {filtered.map((m) => (
              <li key={m.id} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-slate-900">{m.name}</p>
                    {!m.is_active && <Badge tone="neutral">Inactive</Badge>}
                  </div>
                  <p className="mt-0.5 text-sm text-slate-500">
                    {m.phone || 'No phone saved'}
                    {m.notes ? ` · ${m.notes}` : ''}
                  </p>
                  <p className="text-xs text-slate-400">Added {formatDate(m.created_at)}</p>
                </div>
                {canManage && (
                  <div className="flex items-center gap-2 sm:shrink-0">
                    <Button variant="secondary" size="sm" onClick={() => openEdit(m)}>
                      <Pencil aria-hidden />
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={toggleMutation.isPending}
                      onClick={() => toggleMutation.mutate(m)}
                    >
                      <Power aria-hidden />
                      {m.is_active ? 'Deactivate' : 'Restore'}
                    </Button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        )}
      </Card>

      <ManufacturerDialog
        open={dialogOpen}
        editing={editing}
        onClose={() => {
          setDialogOpen(false);
          setEditing(null);
        }}
        onSaved={() => void queryClient.invalidateQueries({ queryKey: catalogKeys.manufacturers })}
      />
    </div>
  );
}

export function ManufacturerDialog({
  open,
  editing,
  initialName = '',
  onClose,
  onSaved,
}: {
  open: boolean;
  editing?: Manufacturer | null;
  initialName?: string;
  onClose: () => void;
  onSaved: (m?: Manufacturer) => void;
}) {
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ManufacturerForm>({
    resolver: zodResolver(manufacturerSchema),
    values: {
      name: editing?.name ?? initialName,
      phone: editing?.phone ?? '',
      notes: editing?.notes ?? '',
    },
  });

  const handleClose = () => {
    setServerError(null);
    reset();
    onClose();
  };

  const onSubmit = handleSubmit(async (v) => {
    setServerError(null);
    try {
      if (editing) {
        await updateManufacturer(editing.id, {
          name: v.name.trim(),
          phone: emptyToNull(v.phone),
          notes: emptyToNull(v.notes),
        });
        toast.success('Manufacturer updated');
        onSaved();
      } else {
        const created = await createManufacturer({
          name: v.name,
          phone: emptyToNull(v.phone),
          notes: emptyToNull(v.notes),
        });
        toast.success(`${created.name} added`);
        onSaved(created);
      }
      handleClose();
    } catch (err) {
      setServerError(toUserMessage(err));
    }
  });

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => !o && handleClose()}
      title={editing ? 'Edit manufacturer' : 'Add manufacturer'}
      description="Used to track which supplier or brand each product comes from."
      size="sm"
      busy={isSubmitting}
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={isSubmitting}>
            Cancel
          </Button>
          <Button type="submit" form="manufacturer-form" loading={isSubmitting}>
            {editing ? 'Save changes' : 'Add manufacturer'}
          </Button>
        </>
      }
    >
      <form id="manufacturer-form" onSubmit={onSubmit} className="space-y-4" noValidate>
        {serverError && <Alert tone="danger">{serverError}</Alert>}
        <Field label="Name" error={errors.name?.message} required>
          {(p) => <Input {...p} placeholder="e.g. Arvind Mills, Local Supplier" autoFocus {...register('name')} />}
        </Field>
        <Field label="Phone" error={errors.phone?.message}>
          {(p) => <Input {...p} type="tel" inputMode="tel" {...register('phone')} />}
        </Field>
        <Field label="Notes" error={errors.notes?.message} hint="Optional city, contact person or terms">
          {(p) => <Input {...p} {...register('notes')} />}
        </Field>
      </form>
    </Dialog>
  );
}
