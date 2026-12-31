import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowDownUp,
  Boxes,
  History,
  PackagePlus,
  Printer,
  Search,
} from 'lucide-react';
import {
  getVariantMovements,
  inventoryKeys,
  listInventory,
  type InventoryItem,
} from './api';
import { catalogKeys, listCategories, listManufacturers, listSizes } from '@/features/catalog/api';
import { recordStockMovement, type MovementType } from '@/features/barcode/api';
import { StickerPrintDialog, type PrintableItem } from '@/features/barcode/StickerPrintDialog';
import { useAuth } from '@/features/auth/AuthProvider';
import { usePermissions } from '@/features/auth/usePermissions';
import { useOnlineStatus } from '@/offline/useOfflineSync';
import {
  cacheVariantsForShop,
  listCachedInventory,
  queueOfflineMovement,
} from '@/offline/syncEngine';
import { toUserMessage } from '@/lib/errors';
import { formatDateTime, formatINR } from '@/lib/format';
import { Alert, Badge, Card, EmptyState, PageHeader, Skeleton } from '@/components/ui/Primitives';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field, Input, Select } from '@/components/ui/Form';

const MOVEMENT_LABELS: Record<string, string> = {
  opening: 'Opening Stock',
  purchase: 'Purchase / Stock IN',
  sale: 'Sale / Stock OUT',
  return: 'Customer Return',
  damaged: 'Damaged / Lost',
  adjustment: 'Manual Adjustment',
};

export function InventoryPage() {
  const { shop } = useAuth();
  const { can } = usePermissions();
  const online = useOnlineStatus();
  const canAdjust = can('stock.adjust');
  const queryClient = useQueryClient();

  const [search, setSearch] = useState('');
  const [categoryId, setCategoryId] = useState('');
  const [manufacturerId, setManufacturerId] = useState('');
  const [size, setSize] = useState('');
  const [lowStockOnly, setLowStockOnly] = useState(false);

  const [moveTarget, setMoveTarget] = useState<InventoryItem | null>(null);
  const [historyTarget, setHistoryTarget] = useState<InventoryItem | null>(null);
  const [printTarget, setPrintTarget] = useState<InventoryItem | null>(null);

  const filters = useMemo(
    () => ({ search, categoryId, manufacturerId, size, lowStockOnly }),
    [search, categoryId, manufacturerId, size, lowStockOnly],
  );

  const categoriesQuery = useQuery({
    queryKey: catalogKeys.categories,
    queryFn: listCategories,
    enabled: online,
  });
  const manufacturersQuery = useQuery({
    queryKey: catalogKeys.manufacturers,
    queryFn: listManufacturers,
    enabled: online,
  });
  const sizesQuery = useQuery({
    queryKey: catalogKeys.sizes,
    queryFn: listSizes,
    enabled: online,
  });

  const inventoryQuery = useQuery({
    queryKey: inventoryKeys.list(filters),
    queryFn: async () => {
      if (!online && shop?.id) {
        const cached = await listCachedInventory(shop.id, search);
        return cached.map<InventoryItem>((c) => ({
          variant_id: c.variant_id,
          product_id: c.product_id,
          product_name: c.product_name,
          category_id: c.category_id,
          category_name: c.category_name,
          manufacturer_id: c.manufacturer_id,
          manufacturer_name: c.manufacturer_name,
          size: c.size,
          sku: c.sku,
          barcode: c.barcode,
          purchase_price: null,
          selling_price: c.selling_price,
          mrp: c.mrp,
          uniform_pricing: c.uniform_pricing,
          quantity: c.quantity,
          is_low_stock: c.quantity <= (shop.low_stock_threshold ?? 5),
          updated_at: c.updated_at,
        }));
      }
      return listInventory(filters);
    },
  });

  // Keep IndexedDB cache fresh whenever online inventory loads.
  useEffect(() => {
    if (online && shop?.id && inventoryQuery.data && inventoryQuery.data.length > 0) {
      void cacheVariantsForShop(shop.id, inventoryQuery.data);
    }
  }, [online, shop?.id, inventoryQuery.data]);

  const items = inventoryQuery.data ?? [];

  const printableItem: PrintableItem[] = useMemo(() => {
    if (!printTarget || !shop || !printTarget.barcode) return [];
    return [
      {
        key: printTarget.variant_id,
        shopName: shop.name,
        productName: printTarget.product_name,
        manufacturerName: printTarget.manufacturer_name,
        size: printTarget.size,
        sellingPrice: Number(printTarget.selling_price),
        mrp: printTarget.mrp !== null ? Number(printTarget.mrp) : null,
        barcode: printTarget.barcode,
        sku: printTarget.sku,
        defaultCopies: printTarget.quantity > 0 ? Math.min(printTarget.quantity, 40) : 1,
      },
    ];
  }, [printTarget, shop]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Inventory"
        description="Search stock across products, manufacturers, sizes and barcodes."
        actions={
          <Button asChild>
            <Link to="/add-stock">
              <PackagePlus aria-hidden />
              Add stock
            </Link>
          </Button>
        }
      />

      {!online && (
        <Alert tone="warning" title="Offline mode">
          Showing your <strong>last synced stock balances</strong>. Stock operations you record will be queued
          and synced when internet returns.
        </Alert>
      )}

      {/* Search & filters */}
      <Card>
        <div className="grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5">
          <div className="relative sm:col-span-2">
            <Search
              className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400"
              aria-hidden
            />
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search product, manufacturer, SKU or barcode…"
              className="pl-9"
              aria-label="Search inventory"
            />
          </div>

          <Select
            aria-label="Filter by category"
            value={categoryId}
            onChange={(e) => setCategoryId(e.target.value)}
            disabled={!online}
          >
            <option value="">All categories</option>
            {(categoriesQuery.data ?? [])
              .filter((c) => c.is_active)
              .map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name}
                </option>
              ))}
          </Select>

          <Select
            aria-label="Filter by manufacturer"
            value={manufacturerId}
            onChange={(e) => setManufacturerId(e.target.value)}
            disabled={!online}
          >
            <option value="">All manufacturers</option>
            {(manufacturersQuery.data ?? [])
              .filter((m) => m.is_active)
              .map((m) => (
                <option key={m.id} value={m.id}>
                  {m.name}
                </option>
              ))}
          </Select>

          <Select
            aria-label="Filter by size"
            value={size}
            onChange={(e) => setSize(e.target.value)}
            disabled={!online}
          >
            <option value="">All sizes</option>
            {(sizesQuery.data ?? []).map((s) => (
              <option key={s.id} value={s.name}>
                {s.name}
              </option>
            ))}
          </Select>

          <label className="inline-flex cursor-pointer items-center gap-2 text-sm text-slate-700 sm:col-span-2 lg:col-span-5">
            <input
              type="checkbox"
              className="size-4 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
              checked={lowStockOnly}
              onChange={(e) => setLowStockOnly(e.target.checked)}
            />
            Show low-stock items only
          </label>
        </div>
      </Card>

      {inventoryQuery.isError && <Alert tone="danger">{toUserMessage(inventoryQuery.error)}</Alert>}

      <Card>
        {inventoryQuery.isPending ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<Boxes />}
            title={search || categoryId || manufacturerId || size || lowStockOnly ? 'No matching items' : 'No inventory yet'}
            description={
              search || categoryId || manufacturerId || size || lowStockOnly
                ? 'Try clearing some filters.'
                : 'Add your first product and stock in Add Stock.'
            }
            action={
              !search ? (
                <Button asChild>
                  <Link to="/add-stock">
                    <PackagePlus aria-hidden />
                    Add stock
                  </Link>
                </Button>
              ) : undefined
            }
          />
        ) : (
          <div className="divide-y divide-slate-100">
            {items.map((item) => (
              <div
                key={item.variant_id}
                className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:p-5"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <p className="font-semibold text-slate-900">{item.product_name}</p>
                    <span className="text-sm text-slate-500">· {item.manufacturer_name}</span>
                    {item.size && <Badge tone="neutral">{item.size}</Badge>}
                    {item.category_name && <Badge tone="info">{item.category_name}</Badge>}
                    {item.is_low_stock && <Badge tone="warning">Low stock</Badge>}
                  </div>
                  <p className="mt-1 font-mono text-xs text-slate-500">
                    {item.barcode ? `Barcode: ${item.barcode} · ` : ''}
                    SKU: {item.sku}
                  </p>
                  <div className="mt-1 flex flex-wrap items-center gap-3 text-sm">
                    <span className="font-bold text-slate-900">Sell: {formatINR(item.selling_price)}</span>
                    {item.purchase_price !== null && (
                      <span className="text-slate-500">Cost: {formatINR(item.purchase_price)}</span>
                    )}
                    {item.mrp !== null && item.mrp > item.selling_price && (
                      <span className="text-slate-400 line-through">MRP {formatINR(item.mrp)}</span>
                    )}
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2 sm:shrink-0">
                  <div className="mr-2 text-left sm:text-right">
                    <p className="text-[11px] font-medium uppercase text-slate-400">Stock</p>
                    <p className={`text-xl font-bold ${item.is_low_stock ? 'text-amber-700' : 'text-slate-900'}`}>
                      {item.quantity}
                    </p>
                  </div>
                  <Button variant="secondary" size="sm" onClick={() => setMoveTarget(item)}>
                    <ArrowDownUp aria-hidden />
                    Update stock
                  </Button>
                  {online && (
                    <Button variant="ghost" size="sm" onClick={() => setHistoryTarget(item)}>
                      <History aria-hidden />
                      History
                    </Button>
                  )}
                  {item.barcode && (
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-9"
                      aria-label={`Print label for ${item.product_name}`}
                      onClick={() => setPrintTarget(item)}
                    >
                      <Printer className="size-4" aria-hidden />
                    </Button>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </Card>

      <StockMovementDialog
        item={moveTarget}
        canAdjust={canAdjust}
        online={online}
        shopId={shop?.id ?? null}
        onClose={() => setMoveTarget(null)}
        onDone={() => {
          void queryClient.invalidateQueries({ queryKey: ['inventory'] });
          void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
        }}
      />

      <MovementHistoryDialog item={historyTarget} onClose={() => setHistoryTarget(null)} />

      <StickerPrintDialog
        open={Boolean(printTarget)}
        onOpenChange={(o) => !o && setPrintTarget(null)}
        items={printableItem}
      />
    </div>
  );
}

function StockMovementDialog({
  item,
  canAdjust,
  online,
  shopId,
  onClose,
  onDone,
}: {
  item: InventoryItem | null;
  canAdjust: boolean;
  online: boolean;
  shopId: string | null;
  onClose: () => void;
  onDone: () => void;
}) {
  const [type, setType] = useState<MovementType>('sale');
  const [qtyInput, setQtyInput] = useState('1');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const allowed: MovementType[] = canAdjust && online
    ? ['sale', 'purchase', 'return', 'damaged', 'adjustment']
    : ['sale', 'purchase', 'return', 'damaged'];

  const handleClose = () => {
    setError(null);
    setQtyInput('1');
    setReference('');
    setNotes('');
    onClose();
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!item) return;
    setError(null);

    const qty = Number(qtyInput);
    if (!Number.isInteger(qty) || qty === 0) {
      setError('Enter a valid non-zero whole number.');
      return;
    }
    if (type !== 'adjustment' && qty < 0) {
      setError('Quantity must be positive.');
      return;
    }
    if (type === 'adjustment' && !notes.trim()) {
      setError('Please enter a reason for the adjustment.');
      return;
    }

    const idempotencyKey = crypto.randomUUID();
    setSubmitting(true);
    try {
      if (!online && shopId) {
        await queueOfflineMovement({
          shopId,
          variantId: item.variant_id,
          itemLabel: `${item.product_name} (${item.manufacturer_name}${item.size ? ` · ${item.size}` : ''})`,
          movementType: type,
          quantity: qty,
          notes,
          reference,
          idempotencyKey,
        });
        toast.info('Saved offline — will sync when internet returns');
        onDone();
        handleClose();
        return;
      }

      const mov = await recordStockMovement({
        variantId: item.variant_id,
        movementType: type,
        quantity: qty,
        notes,
        reference,
        idempotencyKey,
      });
      toast.success(`Stock updated: ${mov.previous_balance} → ${mov.new_balance}`);
      onDone();
      handleClose();
    } catch (err) {
      setError(toUserMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog
      open={Boolean(item)}
      onOpenChange={(o) => !o && handleClose()}
      title="Update stock"
      description={
        item
          ? `${item.product_name} · ${item.manufacturer_name}${item.size ? ` · Size ${item.size}` : ''} (Current: ${item.quantity})`
          : undefined
      }
      size="sm"
      busy={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="inv-move-form" loading={submitting}>
            {online ? 'Confirm update' : 'Queue offline'}
          </Button>
        </>
      }
    >
      <form id="inv-move-form" onSubmit={handleSubmit} className="space-y-4">
        {error && <Alert tone="danger">{error}</Alert>}
        <Field label="Operation" required>
          {(p) => (
            <Select {...p} value={type} onChange={(e) => setType(e.target.value as MovementType)}>
              {allowed.map((t) => (
                <option key={t} value={t}>
                  {MOVEMENT_LABELS[t]}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label={type === 'adjustment' ? 'Quantity change (+/-)' : 'Quantity'} required>
          {(p) => (
            <Input
              {...p}
              type="number"
              inputMode="numeric"
              value={qtyInput}
              onChange={(e) => setQtyInput(e.target.value)}
              min={type === 'adjustment' ? -100000 : 1}
              max={100000}
            />
          )}
        </Field>
        <Field label="Bill / Reference (optional)">
          {(p) => <Input {...p} value={reference} onChange={(e) => setReference(e.target.value)} maxLength={100} />}
        </Field>
        <Field label={type === 'adjustment' ? 'Reason (required)' : 'Notes (optional)'} required={type === 'adjustment'}>
          {(p) => <Input {...p} value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />}
        </Field>
      </form>
    </Dialog>
  );
}

function MovementHistoryDialog({ item, onClose }: { item: InventoryItem | null; onClose: () => void }) {
  const query = useQuery({
    queryKey: inventoryKeys.movements(item?.variant_id ?? ''),
    queryFn: () => getVariantMovements(item!.variant_id),
    enabled: Boolean(item?.variant_id),
  });

  const rows = query.data ?? [];

  return (
    <Dialog
      open={Boolean(item)}
      onOpenChange={(o) => !o && onClose()}
      title="Stock movement ledger"
      description={
        item
          ? `${item.product_name} · ${item.manufacturer_name}${item.size ? ` · Size ${item.size}` : ''}`
          : undefined
      }
      size="lg"
      footer={
        <Button variant="secondary" onClick={onClose}>
          Close
        </Button>
      }
    >
      {query.isPending ? (
        <Skeleton className="h-32 w-full" />
      ) : query.isError ? (
        <Alert tone="danger">{toUserMessage(query.error)}</Alert>
      ) : rows.length === 0 ? (
        <p className="py-6 text-center text-sm text-slate-500">No stock movements recorded yet.</p>
      ) : (
        <ul className="divide-y divide-slate-100">
          {rows.map((m) => (
            <li key={m.id} className="flex flex-col gap-1 py-3 text-sm sm:flex-row sm:items-center sm:justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <Badge tone={m.quantity_delta > 0 ? 'success' : 'warning'}>
                    {MOVEMENT_LABELS[m.movement_type] ?? m.movement_type}
                  </Badge>
                  <span className="font-semibold text-slate-900">
                    {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                  </span>
                  <span className="text-slate-500">
                    ({m.previous_balance} → {m.new_balance})
                  </span>
                </div>
                {(m.reference || m.notes) && (
                  <p className="mt-0.5 text-xs text-slate-500">
                    {m.reference ? `Ref: ${m.reference}` : ''}
                    {m.reference && m.notes ? ' · ' : ''}
                    {m.notes ?? ''}
                  </p>
                )}
              </div>
              <div className="text-xs text-slate-400 sm:text-right">
                <p className="font-medium text-slate-600">{m.performed_by_name}</p>
                <p>{formatDateTime(m.created_at)}</p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
