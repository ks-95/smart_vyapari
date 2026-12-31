import { useCallback, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  Barcode as BarcodeIcon,
  CheckCircle2,
  PackagePlus,
  Printer,
  ScanLine,
  Search,
  Usb,
} from 'lucide-react';
import {
  barcodeKeys,
  listBarcodeCatalog,
  lookupVariantByBarcode,
  recordStockMovement,
  type BarcodeVariant,
  type MovementType,
} from './api';
import { CameraScanner } from './CameraScanner';
import { StickerPrintDialog, type PrintableItem } from './StickerPrintDialog';
import { useAuth } from '@/features/auth/AuthProvider';
import { usePermissions } from '@/features/auth/usePermissions';
import { useKeyboardScanner } from '@/hooks/useKeyboardScanner';
import { useOnlineStatus } from '@/offline/useOfflineSync';
import {
  cacheVariantsForShop,
  findCachedVariantByBarcode,
  listCachedInventory,
  queueOfflineMovement,
} from '@/offline/syncEngine';
import { toUserMessage } from '@/lib/errors';
import { formatINR } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Alert, Badge, Card, CardBody, CardHeader, EmptyState, PageHeader, Skeleton } from '@/components/ui/Primitives';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Form';

type Tab = 'scan' | 'print';

const MOVEMENT_META: Record<MovementType, { label: string; hint: string; direction: 'in' | 'out' | 'signed' }> = {
  purchase: { label: 'Purchase / Stock IN', hint: 'Adds units to stock', direction: 'in' },
  sale: { label: 'Sale / Stock OUT', hint: 'Removes units from stock', direction: 'out' },
  return: { label: 'Customer Return', hint: 'Adds returned units back', direction: 'in' },
  damaged: { label: 'Damaged / Lost', hint: 'Removes damaged units', direction: 'out' },
  adjustment: { label: 'Manual Adjustment (+/-)', hint: 'Owner/Manager only. Reason required.', direction: 'signed' },
};

export function BarcodePage() {
  const [tab, setTab] = useState<Tab>('scan');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Barcode"
        description="Scan barcodes to update stock (with confirmation), or reprint A4 sticker sheets for your normal printer."
      />

      <div className="inline-flex rounded-xl border border-slate-200 bg-white p-1 shadow-sm" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'scan'}
          onClick={() => setTab('scan')}
          className={cn(
            'inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors',
            tab === 'scan' ? 'bg-brand-700 text-white' : 'text-slate-600 hover:bg-slate-100',
          )}
        >
          <ScanLine className="size-4" aria-hidden />
          Scan &amp; Update Stock
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'print'}
          onClick={() => setTab('print')}
          className={cn(
            'inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors',
            tab === 'print' ? 'bg-brand-700 text-white' : 'text-slate-600 hover:bg-slate-100',
          )}
        >
          <Printer className="size-4" aria-hidden />
          Print A4 Stickers
        </button>
      </div>

      {tab === 'scan' ? <ScanTab /> : <PrintTab />}
    </div>
  );
}

function ScanTab() {
  const { shop } = useAuth();
  const { can } = usePermissions();
  const online = useOnlineStatus();
  const canAdjust = can('stock.adjust');
  const queryClient = useQueryClient();

  const [cameraActive, setCameraActive] = useState(false);
  const [manualCode, setManualCode] = useState('');
  const [lookingUp, setLookingUp] = useState(false);
  const [lookupError, setLookupError] = useState<string | null>(null);
  const [notFoundCode, setNotFoundCode] = useState<string | null>(null);
  const [matched, setMatched] = useState<BarcodeVariant | null>(null);

  // Explicit confirmation form state (scanning NEVER silently updates stock)
  const [movementType, setMovementType] = useState<MovementType>('sale');
  const [qtyInput, setQtyInput] = useState('1');
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [lastSuccess, setLastSuccess] = useState<{
    name: string;
    previous: number;
    next: number;
    delta: number;
    type: MovementType;
  } | null>(null);

  const performLookup = useCallback(async (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    setLookingUp(true);
    setLookupError(null);
    setNotFoundCode(null);
    setSubmitError(null);
    setManualCode(code);
    try {
      let found: BarcodeVariant | null = null;
      if (online) {
        found = await lookupVariantByBarcode(code);
      } else if (shop?.id) {
        const cached = await findCachedVariantByBarcode(shop.id, code);
        if (cached) {
          found = {
            variant_id: cached.variant_id,
            product_id: cached.product_id,
            product_name: cached.product_name,
            category_name: cached.category_name,
            manufacturer_id: cached.manufacturer_id,
            manufacturer_name: cached.manufacturer_name,
            size: cached.size,
            sku: cached.sku,
            barcode: cached.barcode ?? code,
            selling_price: cached.selling_price,
            mrp: cached.mrp,
            uniform_pricing: cached.uniform_pricing,
            is_active: cached.is_active,
            quantity: cached.quantity,
          };
        }
      }
      if (!found) {
        setMatched(null);
        setNotFoundCode(code);
      } else {
        setMatched(found);
        setIdempotencyKey(crypto.randomUUID());
        setQtyInput('1');
        setCameraActive(false);
        toast.success(online ? `Found: ${found.product_name}` : `Found offline: ${found.product_name}`);
      }
    } catch (err) {
      setLookupError(toUserMessage(err));
    } finally {
      setLookingUp(false);
    }
  }, [online, shop?.id]);

  // USB / Bluetooth keyboard-wedge scanners work automatically on this tab.
  useKeyboardScanner({
    enabled: true,
    onScan: (code) => {
      void performLookup(code);
    },
  });

  const handleManualSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    void performLookup(manualCode);
  };

  const handleConfirmOperation = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!matched) return;
    setSubmitError(null);

    const qty = Number(qtyInput);
    if (!Number.isInteger(qty) || qty === 0) {
      setSubmitError('Enter a valid non-zero whole number for quantity.');
      return;
    }
    if (movementType !== 'adjustment' && qty < 0) {
      setSubmitError('Quantity must be a positive number.');
      return;
    }
    if (movementType === 'adjustment' && !notes.trim()) {
      setSubmitError('Enter a reason in the Notes field for a manual adjustment.');
      return;
    }

    setSubmitting(true);
    try {
      if (!online && shop?.id) {
        await queueOfflineMovement({
          shopId: shop.id,
          variantId: matched.variant_id,
          itemLabel: `${matched.product_name} (${matched.manufacturer_name}${matched.size ? ` · ${matched.size}` : ''})`,
          movementType,
          quantity: qty,
          notes,
          reference,
          idempotencyKey,
        });
        toast.info('Saved offline — will sync automatically when internet returns');
        setIdempotencyKey(crypto.randomUUID());
        setQtyInput('1');
        setReference('');
        setNotes('');
        return;
      }

      const mov = await recordStockMovement({
        variantId: matched.variant_id,
        movementType,
        quantity: qty,
        notes,
        reference,
        idempotencyKey,
      });
      setLastSuccess({
        name: `${matched.product_name} (${matched.manufacturer_name}${matched.size ? ` · ${matched.size}` : ''})`,
        previous: mov.previous_balance,
        next: mov.new_balance,
        delta: mov.quantity_delta,
        type: mov.movement_type,
      });
      setMatched({ ...matched, quantity: mov.new_balance });
      setIdempotencyKey(crypto.randomUUID());
      setQtyInput('1');
      setReference('');
      setNotes('');
      toast.success(`Stock updated: ${mov.previous_balance} → ${mov.new_balance}`);
      void queryClient.invalidateQueries({ queryKey: ['barcode-catalog'] });
      void queryClient.invalidateQueries({ queryKey: ['inventory'] });
    } catch (err) {
      setSubmitError(toUserMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const allowedTypes: MovementType[] = canAdjust
    ? ['sale', 'purchase', 'return', 'damaged', 'adjustment']
    : ['sale', 'purchase', 'return', 'damaged'];

  return (
    <div className="grid gap-6 lg:grid-cols-[1.05fr_1fr]">
      {/* Left: scanner inputs */}
      <Card>
        <CardHeader
          title="Scan or enter barcode"
          description="Supports Android camera, USB/Bluetooth scanners, and manual entry."
          action={
            <Badge tone="info">
              <Usb className="size-3.5" aria-hidden />
              USB ready
            </Badge>
          }
        />
        <CardBody className="space-y-5">
          <form onSubmit={handleManualSubmit} className="flex flex-col gap-2 sm:flex-row">
            <Input
              value={manualCode}
              onChange={(e) => setManualCode(e.target.value)}
              placeholder="Scan with USB scanner or type barcode…"
              className="font-mono"
              aria-label="Barcode number"
            />
            <Button type="submit" loading={lookingUp} disabled={!manualCode.trim()} className="sm:shrink-0">
              <Search aria-hidden />
              Find item
            </Button>
          </form>

          {lookupError && <Alert tone="danger">{lookupError}</Alert>}

          {notFoundCode && (
            <Alert tone="warning" title={`No item found for barcode "${notFoundCode}"`}>
              <p className="mb-3">
                This barcode does not match any product in your shop. Double-check the number or add it as a new
                product.
              </p>
              <Button asChild variant="secondary" size="sm">
                <Link to="/add-stock">
                  <PackagePlus aria-hidden />
                  Add new product
                </Link>
              </Button>
            </Alert>
          )}

          <CameraScanner onScan={(code) => void performLookup(code)} active={cameraActive} onActiveChange={setCameraActive} />
        </CardBody>
      </Card>

      {/* Right: matched item & explicit stock confirmation */}
      <div className="space-y-4">
        {lastSuccess && (
          <Alert tone="success" title="Stock movement recorded">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="size-4 shrink-0" aria-hidden />
              <span>
                <strong>{lastSuccess.name}</strong>: {MOVEMENT_META[lastSuccess.type].label} (
                {lastSuccess.delta > 0 ? `+${lastSuccess.delta}` : lastSuccess.delta}) · Balance{' '}
                {lastSuccess.previous} → <strong>{lastSuccess.next}</strong>
              </span>
            </div>
          </Alert>
        )}

        <Card>
          <CardHeader
            title="Confirm stock operation"
            description="Scanning only identifies the item — nothing changes until you confirm below."
          />
          <CardBody>
            {!matched ? (
              <EmptyState
                icon={<BarcodeIcon />}
                title="No barcode scanned yet"
                description="Scan a sticker or enter its barcode on the left to load the item details and update stock."
                className="py-10"
              />
            ) : (
              <div className="space-y-5">
                <div className="rounded-xl border border-slate-200 bg-slate-50 p-4">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-lg font-bold text-slate-900">{matched.product_name}</p>
                      <p className="text-sm text-slate-600">{matched.manufacturer_name}</p>
                      <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                        {matched.size && <Badge tone="neutral">Size: {matched.size}</Badge>}
                        <Badge tone="brand">{formatINR(matched.selling_price)}</Badge>
                        {matched.mrp && matched.mrp > matched.selling_price && (
                          <span className="text-slate-500 line-through">MRP {formatINR(matched.mrp)}</span>
                        )}
                      </div>
                    </div>
                    <div className="text-right">
                      <p className="text-xs font-medium text-slate-500">In stock</p>
                      <p className="text-2xl font-bold text-slate-900">{matched.quantity}</p>
                    </div>
                  </div>
                  <p className="mt-3 border-t border-slate-200 pt-2 font-mono text-xs text-slate-500">
                    Barcode: {matched.barcode} · SKU: {matched.sku}
                  </p>
                </div>

                {!matched.is_active ? (
                  <Alert tone="warning">This item is archived and cannot receive stock movements.</Alert>
                ) : (
                  <form onSubmit={handleConfirmOperation} className="space-y-4">
                    {submitError && <Alert tone="danger">{submitError}</Alert>}

                    <Field label="Operation" hint={MOVEMENT_META[movementType].hint} required>
                      {(p) => (
                        <Select
                          {...p}
                          value={movementType}
                          onChange={(e) => setMovementType(e.target.value as MovementType)}
                        >
                          {allowedTypes.map((t) => (
                            <option key={t} value={t}>
                              {MOVEMENT_META[t].label}
                            </option>
                          ))}
                        </Select>
                      )}
                    </Field>

                    <div className="grid gap-4 sm:grid-cols-2">
                      <Field
                        label={movementType === 'adjustment' ? 'Quantity change (+/-)' : 'Quantity'}
                        required
                      >
                        {(p) => (
                          <Input
                            {...p}
                            type="number"
                            inputMode="numeric"
                            value={qtyInput}
                            onChange={(e) => setQtyInput(e.target.value)}
                            min={movementType === 'adjustment' ? -100000 : 1}
                            max={100000}
                          />
                        )}
                      </Field>
                      <Field label="Bill / Reference (optional)">
                        {(p) => (
                          <Input
                            {...p}
                            value={reference}
                            onChange={(e) => setReference(e.target.value)}
                            placeholder="e.g. INV-102"
                            maxLength={100}
                          />
                        )}
                      </Field>
                    </div>

                    <Field
                      label={movementType === 'adjustment' ? 'Reason (required)' : 'Notes (optional)'}
                      required={movementType === 'adjustment'}
                    >
                      {(p) => (
                        <Input
                          {...p}
                          value={notes}
                          onChange={(e) => setNotes(e.target.value)}
                          placeholder={movementType === 'adjustment' ? 'e.g. Physical count mismatch' : 'Optional note'}
                          maxLength={500}
                        />
                      )}
                    </Field>

                    <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={submitting}
                        onClick={() => {
                          setMatched(null);
                          setManualCode('');
                          setSubmitError(null);
                        }}
                      >
                        Clear item
                      </Button>
                      <Button type="submit" size="lg" loading={submitting}>
                        Confirm {movementType === 'adjustment' ? 'adjustment' : MOVEMENT_META[movementType].label}
                      </Button>
                    </div>
                  </form>
                )}
              </div>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function PrintTab() {
  const { shop } = useAuth();
  const online = useOnlineStatus();
  const [search, setSearch] = useState('');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [printOpen, setPrintOpen] = useState(false);

  const query = useQuery({
    queryKey: barcodeKeys.catalog(search),
    queryFn: async () => {
      if (!online && shop?.id) {
        const cached = await listCachedInventory(shop.id, search);
        return cached
          .filter((c) => Boolean(c.barcode))
          .map<BarcodeVariant>((c) => ({
            variant_id: c.variant_id,
            product_id: c.product_id,
            product_name: c.product_name,
            category_name: c.category_name,
            manufacturer_id: c.manufacturer_id,
            manufacturer_name: c.manufacturer_name,
            size: c.size,
            sku: c.sku,
            barcode: c.barcode!,
            selling_price: c.selling_price,
            mrp: c.mrp,
            uniform_pricing: c.uniform_pricing,
            is_active: c.is_active,
            quantity: c.quantity,
          }));
      }
      const res = await listBarcodeCatalog(search, 150);
      if (shop?.id && res.length > 0) {
        void cacheVariantsForShop(
          shop.id,
          res.map((r) => ({ ...r, category_id: null, updated_at: new Date().toISOString() })),
        );
      }
      return res;
    },
  });

  const items = useMemo(() => query.data ?? [], [query.data]);

  const toggleId = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleAll = () => {
    if (items.length === 0) return;
    const allSelected = items.every((item) => selectedIds.has(item.variant_id));
    if (allSelected) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(items.map((item) => item.variant_id)));
    }
  };

  const printableItems: PrintableItem[] = useMemo(() => {
    if (!shop) return [];
    return items
      .filter((item) => selectedIds.has(item.variant_id))
      .map((item) => ({
        key: item.variant_id,
        shopName: shop.name,
        productName: item.product_name,
        manufacturerName: item.manufacturer_name,
        size: item.size,
        sellingPrice: Number(item.selling_price),
        mrp: item.mrp !== null ? Number(item.mrp) : null,
        barcode: item.barcode,
        sku: item.sku,
        defaultCopies: item.quantity > 0 ? Math.min(item.quantity, 40) : 1,
      }));
  }, [items, selectedIds, shop]);

  const allSelected = items.length > 0 && items.every((item) => selectedIds.has(item.variant_id));

  return (
    <div className="space-y-4">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="relative flex-1 sm:max-w-md">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search product, manufacturer, size, SKU or barcode…"
            className="pl-9"
            aria-label="Search printable items"
          />
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" size="sm" onClick={toggleAll} disabled={items.length === 0}>
            {allSelected ? 'Clear selection' : `Select all (${items.length})`}
          </Button>
          <Button disabled={printableItems.length === 0} onClick={() => setPrintOpen(true)}>
            <Printer aria-hidden />
            Print A4 ({printableItems.length})
          </Button>
        </div>
      </div>

      {query.isError && <Alert tone="danger">{toUserMessage(query.error)}</Alert>}

      <Card>
        {query.isPending ? (
          <div className="space-y-3 p-5">
            <Skeleton className="h-14 w-full" />
            <Skeleton className="h-14 w-full" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={<BarcodeIcon />}
            title={search ? 'No matching items' : 'No barcodes generated yet'}
            description={
              search
                ? 'Try a different search term.'
                : 'Add products in Add Stock to automatically generate unique Code 128 barcodes.'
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
          <ul className="divide-y divide-slate-100">
            {items.map((item) => {
              const checked = selectedIds.has(item.variant_id);
              return (
                <li
                  key={item.variant_id}
                  className={cn(
                    'flex cursor-pointer items-center gap-3 p-4 transition-colors sm:p-5',
                    checked ? 'bg-brand-50/50' : 'hover:bg-slate-50',
                  )}
                  onClick={() => toggleId(item.variant_id)}
                >
                  <input
                    type="checkbox"
                    checked={checked}
                    onChange={() => toggleId(item.variant_id)}
                    onClick={(e) => e.stopPropagation()}
                    className="size-4 shrink-0 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
                    aria-label={`Select ${item.product_name} ${item.size ?? ''}`}
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <p className="font-semibold text-slate-900">{item.product_name}</p>
                      <span className="text-sm text-slate-500">· {item.manufacturer_name}</span>
                      {item.size && <Badge tone="neutral">{item.size}</Badge>}
                    </div>
                    <p className="mt-0.5 font-mono text-xs text-slate-500">
                      {item.barcode} · SKU: {item.sku}
                    </p>
                  </div>
                  <div className="shrink-0 text-right">
                    <p className="font-bold text-slate-900">{formatINR(item.selling_price)}</p>
                    <p className="text-xs text-slate-500">Stock: {item.quantity}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </Card>

      <StickerPrintDialog open={printOpen} onOpenChange={setPrintOpen} items={printableItems} />
    </div>
  );
}
