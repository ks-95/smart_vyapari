import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Pencil, Plus, Power, Ruler, Tags, Trash2 } from 'lucide-react';
import {
  catalogKeys,
  createCategory,
  createSizes,
  deleteSize,
  listCategories,
  listSizes,
  updateCategory,
} from '@/features/catalog/api';
import { toUserMessage } from '@/lib/errors';
import type { Category } from '@/types/catalog';
import { Alert, Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, Skeleton } from '@/components/ui/Primitives';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field, Input } from '@/components/ui/Form';

const QUICK_SIZE_PRESETS = [
  { label: 'Clothing (XS–XXXL)', sizes: ['XS', 'S', 'M', 'L', 'XL', 'XXL', 'XXXL', 'Free Size'] },
  { label: 'Numeric waist (28–42)', sizes: ['28', '30', '32', '34', '36', '38', '40', '42'] },
  { label: 'Footwear (6–11)', sizes: ['6', '7', '8', '9', '10', '11'] },
  { label: 'Weights / Volumes', sizes: ['100g', '250g', '500g', '1kg', '250ml', '500ml', '1L'] },
];

export function CategoriesPage() {
  return (
    <div className="space-y-6">
      <PageHeader
        title="Categories & Sizes"
        description="Optional groupings and reusable size suggestions tailored to your business."
      />
      <CategoriesSection />
      <SizesSection />
    </div>
  );
}

function CategoriesSection() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const [editing, setEditing] = useState<Category | null>(null);
  const [editName, setEditName] = useState('');

  const query = useQuery({ queryKey: catalogKeys.categories, queryFn: listCategories });

  const addMutation = useMutation({
    mutationFn: (n: string) => createCategory(n),
    onSuccess: () => {
      setName('');
      toast.success('Category added');
      void queryClient.invalidateQueries({ queryKey: catalogKeys.categories });
    },
    onError: (err) => toast.error(toUserMessage(err)),
  });

  const updateMutation = useMutation({
    mutationFn: ({ id, patch }: { id: string; patch: Partial<Pick<Category, 'name' | 'is_active'>> }) =>
      updateCategory(id, patch),
    onSuccess: () => {
      setEditing(null);
      toast.success('Category updated');
      void queryClient.invalidateQueries({ queryKey: catalogKeys.categories });
    },
    onError: (err) => toast.error(toUserMessage(err)),
  });

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = name.trim();
    if (!trimmed) return;
    addMutation.mutate(trimmed);
  };

  const categories = query.data ?? [];

  return (
    <Card>
      <CardHeader
        title="Product categories"
        description="Optional labels used to organize and filter products (e.g. Shirts, Footwear, Snacks, Hardware)."
      />
      <CardBody className="space-y-5">
        <form onSubmit={handleAdd} className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Add a category (e.g. Shirts, Sarees, Electronics…)"
            maxLength={60}
            aria-label="New category name"
          />
          <Button type="submit" loading={addMutation.isPending} disabled={!name.trim()} className="sm:shrink-0">
            <Plus aria-hidden />
            Add category
          </Button>
        </form>

        {query.isError && <Alert tone="danger">{toUserMessage(query.error)}</Alert>}

        {query.isPending ? (
          <Skeleton className="h-16 w-full" />
        ) : categories.length === 0 ? (
          <EmptyState
            icon={<Tags />}
            title="No categories yet"
            description="Categories are completely optional — you can add them anytime to group your products."
            className="py-8"
          />
        ) : (
          <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
            {categories.map((cat) => (
              <li key={cat.id} className="flex items-center justify-between gap-3 px-4 py-3">
                <div className="flex min-w-0 items-center gap-2">
                  <span className={`truncate font-medium ${cat.is_active ? 'text-slate-900' : 'text-slate-400'}`}>
                    {cat.name}
                  </span>
                  {!cat.is_active && <Badge tone="neutral">Inactive</Badge>}
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <Button
                    variant="ghost"
                    size="sm"
                    onClick={() => {
                      setEditing(cat);
                      setEditName(cat.name);
                    }}
                  >
                    <Pencil aria-hidden />
                    Rename
                  </Button>
                  <Button
                    variant="ghost"
                    size="sm"
                    disabled={updateMutation.isPending}
                    onClick={() => updateMutation.mutate({ id: cat.id, patch: { is_active: !cat.is_active } })}
                  >
                    <Power aria-hidden />
                    {cat.is_active ? 'Hide' : 'Show'}
                  </Button>
                </div>
              </li>
            ))}
          </ul>
        )}
      </CardBody>

      <Dialog
        open={Boolean(editing)}
        onOpenChange={(o) => !o && setEditing(null)}
        title="Rename category"
        size="sm"
        busy={updateMutation.isPending}
        footer={
          <>
            <Button variant="secondary" onClick={() => setEditing(null)} disabled={updateMutation.isPending}>
              Cancel
            </Button>
            <Button
              loading={updateMutation.isPending}
              disabled={!editName.trim()}
              onClick={() =>
                editing && updateMutation.mutate({ id: editing.id, patch: { name: editName.trim() } })
              }
            >
              Save
            </Button>
          </>
        }
      >
        <Field label="Category name" required>
          {(p) => <Input {...p} value={editName} onChange={(e) => setEditName(e.target.value)} maxLength={60} />}
        </Field>
      </Dialog>
    </Card>
  );
}

function SizesSection() {
  const queryClient = useQueryClient();
  const [input, setInput] = useState('');

  const query = useQuery({ queryKey: catalogKeys.sizes, queryFn: listSizes });
  const sizes = query.data ?? [];

  const addMutation = useMutation({
    mutationFn: (names: string[]) => createSizes(names, sizes.length),
    onSuccess: (_res, names) => {
      setInput('');
      toast.success(names.length === 1 ? `Added size "${names[0]}"` : `Added ${names.length} sizes`);
      void queryClient.invalidateQueries({ queryKey: catalogKeys.sizes });
    },
    onError: (err) => toast.error(toUserMessage(err)),
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteSize(id),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: catalogKeys.sizes }),
    onError: (err) => toast.error(toUserMessage(err)),
  });

  const handleAdd = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = input
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    if (parsed.length === 0) return;
    addMutation.mutate(parsed);
  };

  return (
    <Card>
      <CardHeader
        title="Reusable size suggestions"
        description="These appear as quick-tap chips during stock entry. Any new size typed during stock entry is saved here automatically."
      />
      <CardBody className="space-y-5">
        <form onSubmit={handleAdd} className="flex flex-col gap-2 sm:flex-row">
          <Input
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="Add sizes separated by commas (e.g. S, M, L, XL or 250g, 500g, 1kg)"
            aria-label="New sizes"
          />
          <Button type="submit" loading={addMutation.isPending} disabled={!input.trim()} className="sm:shrink-0">
            <Plus aria-hidden />
            Add sizes
          </Button>
        </form>

        <div>
          <p className="mb-2 text-xs font-medium uppercase tracking-wide text-slate-500">Quick-add presets</p>
          <div className="flex flex-wrap gap-2">
            {QUICK_SIZE_PRESETS.map((preset) => (
              <Button
                key={preset.label}
                type="button"
                variant="secondary"
                size="sm"
                disabled={addMutation.isPending}
                onClick={() => addMutation.mutate(preset.sizes)}
              >
                + {preset.label}
              </Button>
            ))}
          </div>
        </div>

        {query.isPending ? (
          <Skeleton className="h-12 w-full" />
        ) : sizes.length === 0 ? (
          <EmptyState
            icon={<Ruler />}
            title="No saved sizes yet"
            description="Add your shop's sizes above or pick a preset. You can always type custom sizes during stock entry too."
            className="py-8"
          />
        ) : (
          <div className="flex flex-wrap gap-2">
            {sizes.map((s) => (
              <span
                key={s.id}
                className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-slate-50 py-1 pl-3 pr-1.5 text-sm font-medium text-slate-800"
              >
                {s.name}
                <button
                  type="button"
                  onClick={() => deleteMutation.mutate(s.id)}
                  disabled={deleteMutation.isPending}
                  className="rounded-full p-1 text-slate-400 hover:bg-slate-200 hover:text-red-600"
                  aria-label={`Remove size ${s.name}`}
                >
                  <Trash2 className="size-3.5" aria-hidden />
                </button>
              </span>
            ))}
          </div>
        )}
      </CardBody>
    </Card>
  );
}
