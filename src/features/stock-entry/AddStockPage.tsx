import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import {
  ArrowLeft,
  ArrowRight,
  Barcode,
  Check,
  Factory,
  IndianRupee,
  PackagePlus,
  Plus,
  Printer,
  RotateCcw,
  Ruler,
  Search,
  Trash2,
} from 'lucide-react';
import {
  catalogKeys,
  createStockEntry,
  getProductEntryContext,
  listCategories,
  listManufacturers,
  listSizes,
  searchProducts,
} from '@/features/catalog/api';
import { ManufacturerDialog } from '@/features/manufacturers/ManufacturersPage';
import { StickerCard } from '@/features/barcode/StickerCard';
import { StickerPrintDialog, type PrintableItem } from '@/features/barcode/StickerPrintDialog';
import { useAuth } from '@/features/auth/AuthProvider';
import { usePermissions } from '@/features/auth/usePermissions';
import { useOnlineStatus } from '@/offline/useOfflineSync';
import { toUserMessage } from '@/lib/errors';
import { formatINR } from '@/lib/format';
import { cn } from '@/lib/utils';
import type { Manufacturer, ProductSummary, StockEntryResult } from '@/types/catalog';
import {
  buildStockEntryPayload,
  createEmptyVariant,
  createLineFromManufacturer,
  findExistingLine,
  normalizeSize,
  validateLinesForPricing,
  type ManufacturerLineDraft,
  type VariantDraft,
} from './entryModel';
import { Alert, Badge, Card, CardBody, CardHeader, PageHeader } from '@/components/ui/Primitives';
import { Button } from '@/components/ui/Button';
import { Field, Input, Select } from '@/components/ui/Form';

const STEPS = [
  { id: 1, title: 'Product', icon: PackagePlus },
  { id: 2, title: 'Manufacturers', icon: Factory },
  { id: 3, title: 'Sizes & Qty', icon: Ruler },
  { id: 4, title: 'Price', icon: IndianRupee },
  { id: 5, title: 'Barcode', icon: Barcode },
] as const;

export function AddStockPage() {
  const { shop } = useAuth();
  const { can } = usePermissions();
  const online = useOnlineStatus();
  const queryClient = useQueryClient();
  const canEditExistingPrices = can('prices.edit');

  const [step, setStep] = useState<number>(1);
  const [idempotencyKey, setIdempotencyKey] = useState<string>(() => crypto.randomUUID());

  // Step 1: Product
  const [productName, setProductName] = useState('');
  const [selectedProduct, setSelectedProduct] = useState<ProductSummary | null>(null);
  const [categoryId, setCategoryId] = useState('');

  // Step 2–4: Manufacturers → Sizes → Prices
  const [mfrSearch, setMfrSearch] = useState('');
  const [addMfrOpen, setAddMfrOpen] = useState(false);
  const [lines, setLines] = useState<ManufacturerLineDraft[]>([]);
  const [customSizeInputs, setCustomSizeInputs] = useState<Record<string, string>>({});

  // Optional entry metadata
  const [reference, setReference] = useState('');
  const [notes, setNotes] = useState('');

  // Submission & Step 5: Barcodes
  const [stepError, setStepError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [result, setResult] = useState<StockEntryResult | null>(null);
  const [printOpen, setPrintOpen] = useState(false);

  // Queries
  const categoriesQuery = useQuery({ queryKey: catalogKeys.categories, queryFn: listCategories });
  const manufacturersQuery = useQuery({ queryKey: catalogKeys.manufacturers, queryFn: listManufacturers });
  const sizesQuery = useQuery({ queryKey: catalogKeys.sizes, queryFn: listSizes });

  const productSearchQuery = useQuery({
    queryKey: catalogKeys.productSearch(productName),
    queryFn: () => searchProducts(productName),
    enabled: step === 1 && !selectedProduct,
    staleTime: 10_000,
  });

  const contextQuery = useQuery({
    queryKey: catalogKeys.productContext(selectedProduct?.id ?? ''),
    queryFn: () => getProductEntryContext(selectedProduct!.id),
    enabled: Boolean(selectedProduct?.id),
  });

  const activeCategories = useMemo(
    () => (categoriesQuery.data ?? []).filter((c) => c.is_active),
    [categoriesQuery.data],
  );
  const activeManufacturers = useMemo(
    () => (manufacturersQuery.data ?? []).filter((m) => m.is_active),
    [manufacturersQuery.data],
  );
  const savedSizes = useMemo(() => (sizesQuery.data ?? []).map((s) => s.name), [sizesQuery.data]);

  const filteredManufacturers = useMemo(() => {
    const q = mfrSearch.trim().toLowerCase();
    return activeManufacturers.filter((m) => !q || m.name.toLowerCase().includes(q));
  }, [activeManufacturers, mfrSearch]);

  const productSuggestions = useMemo(() => {
    if (selectedProduct) return [];
    const list = productSearchQuery.data ?? [];
    return list;
  }, [productSearchQuery.data, selectedProduct]);

  const exactMatch = useMemo(() => {
    const q = productName.trim().toLowerCase();
    if (!q) return null;
    return (productSearchQuery.data ?? []).find((p) => p.name.trim().toLowerCase() === q) ?? null;
  }, [productName, productSearchQuery.data]);

  const resetAll = () => {
    setStep(1);
    setIdempotencyKey(crypto.randomUUID());
    setProductName('');
    setSelectedProduct(null);
    setCategoryId('');
    setMfrSearch('');
    setLines([]);
    setCustomSizeInputs({});
    setReference('');
    setNotes('');
    setStepError(null);
    setResult(null);
  };

  const selectExistingProduct = (p: ProductSummary) => {
    setSelectedProduct(p);
    setProductName(p.name);
    setCategoryId(p.category_id ?? '');
    setLines([]);
    setStepError(null);
  };

  const toggleManufacturer = (m: Manufacturer) => {
    setStepError(null);
    setLines((prev) => {
      const exists = prev.some((l) => l.manufacturerId === m.id);
      if (exists) return prev.filter((l) => l.manufacturerId !== m.id);
      const existingLine = findExistingLine(contextQuery.data ?? null, m.id);
      return [...prev, createLineFromManufacturer(m.id, m.name, existingLine)];
    });
  };

  const updateLine = (mfrId: string, updater: (line: ManufacturerLineDraft) => ManufacturerLineDraft) => {
    setLines((prev) => prev.map((l) => (l.manufacturerId === mfrId ? updater(l) : l)));
  };

  const addSizeToLine = (mfrId: string, rawSize: string) => {
    const size = normalizeSize(rawSize);
    setStepError(null);
    updateLine(mfrId, (line) => {
      const key = size.toLowerCase();
      if (line.variants.some((v) => normalizeSize(v.size).toLowerCase() === key)) {
        toast.info(size ? `Size "${size}" is already added` : '"No size" is already added');
        return line;
      }
      return { ...line, variants: [...line.variants, createEmptyVariant(size)] };
    });
  };

  const updateVariant = (
    mfrId: string,
    variantId: string,
    patch: Partial<VariantDraft>,
  ) => {
    updateLine(mfrId, (line) => ({
      ...line,
      variants: line.variants.map((v) => (v.id === variantId ? { ...v, ...patch } : v)),
    }));
  };

  const removeVariant = (mfrId: string, variantId: string) => {
    updateLine(mfrId, (line) => ({
      ...line,
      variants: line.variants.filter((v) => v.id !== variantId),
    }));
  };

  const goNext = () => {
    setStepError(null);
    if (step === 1) {
      if (!productName.trim()) {
        setStepError('Enter a product name to continue.');
        return;
      }
      // Auto-link if the user typed an exact existing product name.
      if (!selectedProduct && exactMatch) {
        setSelectedProduct(exactMatch);
        setCategoryId(exactMatch.category_id ?? '');
      }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (lines.length === 0) {
        setStepError('Select at least one manufacturer (or add a new one).');
        return;
      }
      setStep(3);
      return;
    }
    if (step === 3) {
      for (const line of lines) {
        if (line.variants.length === 0) {
          setStepError(`Add at least one size (or "No size") for ${line.manufacturerName}.`);
          return;
        }
      }
      setStep(4);
    }
  };

  const handleSaveEntry = async () => {
    setStepError(null);
    const check = validateLinesForPricing(lines, canEditExistingPrices);
    if (!check.valid) {
      setStepError(check.firstError ?? 'Please check the highlighted fields.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = buildStockEntryPayload({
        idempotencyKey,
        selectedProductId: selectedProduct?.id ?? null,
        productName,
        categoryId: categoryId || null,
        reference,
        notes,
        lines,
        canEditExistingPrices,
      });
      const res = await createStockEntry(payload);
      setResult(res);
      setStep(5);
      toast.success(`Saved ${res.items.length} ${res.items.length === 1 ? 'item' : 'items'} and generated barcodes`);
      void queryClient.invalidateQueries({ queryKey: catalogKeys.sizes });
      void queryClient.invalidateQueries({ queryKey: ['products'] });
    } catch (err) {
      setStepError(toUserMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const printableItems: PrintableItem[] = useMemo(() => {
    if (!result || !shop) return [];
    return result.items.map((item) => ({
      key: item.variant_id,
      shopName: shop.name,
      productName: item.product_name,
      manufacturerName: item.manufacturer_name,
      size: item.size,
      sellingPrice: Number(item.selling_price),
      mrp: item.mrp !== null ? Number(item.mrp) : null,
      barcode: item.barcode,
      sku: item.sku,
      defaultCopies: item.quantity_added > 0 ? item.quantity_added : 1,
    }));
  }, [result, shop]);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Add Stock"
        description="Product → Manufacturer(s) → Size → Price → Barcode. Works for any retail business."
        actions={
          step > 1 && step < 5 ? (
            <Button variant="secondary" size="sm" onClick={resetAll}>
              <RotateCcw aria-hidden />
              Start over
            </Button>
          ) : undefined
        }
      />

      {/* Stepper */}
      <ol className="grid grid-cols-5 gap-2" aria-label="Stock entry steps">
        {STEPS.map(({ id, title, icon: Icon }) => {
          const active = step === id;
          const done = step > id;
          return (
            <li
              key={id}
              className={cn(
                'flex flex-col items-center gap-1 rounded-xl border px-2 py-2.5 text-center transition-colors sm:flex-row sm:justify-center sm:gap-2',
                active
                  ? 'border-brand-600 bg-brand-50 text-brand-800'
                  : done
                    ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    : 'border-slate-200 bg-white text-slate-400',
              )}
              aria-current={active ? 'step' : undefined}
            >
              <span className="flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-bold">
                {done ? <Check className="size-4" aria-hidden /> : <Icon className="size-4" aria-hidden />}
              </span>
              <span className="hidden text-xs font-semibold sm:inline">{title}</span>
            </li>
          );
        })}
      </ol>

      {!online && (
        <Alert tone="warning" title="Internet required for new products">
          Creating new products and unique barcodes requires an active internet connection. To update stock
          offline for existing items, use <strong>Barcode</strong> or <strong>Inventory</strong>.
        </Alert>
      )}

      {stepError && <Alert tone="danger">{stepError}</Alert>}

      {/* ---------------------------------------------------------- STEP 1 ---- */}
      {step === 1 && (
        <Card>
          <CardHeader
            title="Step 1: Product name"
            description="Enter a new product or pick an existing one to add more manufacturers, sizes or stock."
          />
          <CardBody className="space-y-5">
            <Field label="Product name" required hint="Examples: Cotton Shirt, Formal Shoe, Face Cream, Basmati Rice">
              {(p) => (
                <div className="space-y-2">
                  <div className="flex gap-2">
                    <Input
                      {...p}
                      value={productName}
                      onChange={(e) => {
                        setProductName(e.target.value);
                        if (selectedProduct) {
                          setSelectedProduct(null);
                          setLines([]);
                        }
                      }}
                      placeholder="Type product name…"
                      autoFocus
                    />
                    {selectedProduct && (
                      <Button
                        type="button"
                        variant="secondary"
                        onClick={() => {
                          setSelectedProduct(null);
                          setProductName('');
                          setLines([]);
                        }}
                      >
                        Clear
                      </Button>
                    )}
                  </div>

                  {selectedProduct && (
                    <Badge tone="success">
                      <Check className="size-3.5" aria-hidden />
                      Existing product selected — existing manufacturers & prices will load automatically
                    </Badge>
                  )}

                  {!selectedProduct && productSuggestions.length > 0 && (
                    <div className="rounded-lg border border-slate-200 bg-slate-50 p-2">
                      <p className="mb-1.5 px-2 text-xs font-medium text-slate-500">
                        Existing products in your shop
                      </p>
                      <div className="flex flex-wrap gap-2">
                        {productSuggestions.map((item) => (
                          <button
                            key={item.id}
                            type="button"
                            onClick={() => selectExistingProduct(item)}
                            className="rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-sm font-medium text-slate-800 hover:border-brand-600 hover:bg-brand-50"
                          >
                            {item.name}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              )}
            </Field>

            {!selectedProduct && (
              <Field
                label="Category (optional)"
                hint="You can manage categories anytime under Categories & Sizes."
              >
                {(p) => (
                  <Select {...p} value={categoryId} onChange={(e) => setCategoryId(e.target.value)}>
                    <option value="">No category</option>
                    {activeCategories.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </Select>
                )}
              </Field>
            )}

            <div className="flex justify-end">
              <Button size="lg" onClick={goNext}>
                Next: Manufacturers
                <ArrowRight aria-hidden />
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      {/* ---------------------------------------------------------- STEP 2 ---- */}
      {step === 2 && (
        <Card>
          <CardHeader
            title={`Step 2: Manufacturers for "${productName.trim()}"`}
            description="Select one or multiple manufacturers supplying this product."
            action={
              <Button variant="secondary" size="sm" onClick={() => setAddMfrOpen(true)}>
                <Plus aria-hidden />
                New
              </Button>
            }
          />
          <CardBody className="space-y-4">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-slate-400" aria-hidden />
              <Input
                value={mfrSearch}
                onChange={(e) => setMfrSearch(e.target.value)}
                placeholder="Search manufacturers…"
                className="pl-9"
                aria-label="Search manufacturers"
              />
            </div>

            {contextQuery.isFetching && (
              <p className="text-xs text-slate-500">Loading existing manufacturers for this product…</p>
            )}

            {filteredManufacturers.length === 0 ? (
              <div className="rounded-lg border border-dashed border-slate-300 px-4 py-8 text-center">
                <p className="text-sm text-slate-600">
                  {activeManufacturers.length === 0
                    ? 'No manufacturers added yet.'
                    : 'No matching manufacturer found.'}
                </p>
                <Button className="mt-3" variant="secondary" onClick={() => setAddMfrOpen(true)}>
                  <Plus aria-hidden />
                  Add {mfrSearch.trim() ? `"${mfrSearch.trim()}"` : 'manufacturer'}
                </Button>
              </div>
            ) : (
              <div className="grid gap-2.5 sm:grid-cols-2">
                {filteredManufacturers.map((m) => {
                  const selected = lines.some((l) => l.manufacturerId === m.id);
                  const existing = findExistingLine(contextQuery.data ?? null, m.id);
                  return (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() => toggleManufacturer(m)}
                      className={cn(
                        'flex items-center justify-between gap-3 rounded-xl border p-3.5 text-left transition-colors',
                        selected
                          ? 'border-brand-600 bg-brand-50 text-brand-900'
                          : 'border-slate-200 bg-white text-slate-800 hover:bg-slate-50',
                      )}
                    >
                      <div className="min-w-0">
                        <p className="truncate font-semibold">{m.name}</p>
                        {existing && (
                          <p className="text-xs text-slate-500">
                            {existing.variants.length} existing {existing.variants.length === 1 ? 'size' : 'sizes'}
                            {existing.uniform_pricing && existing.selling_price !== null
                              ? ` · Same price ${formatINR(existing.selling_price)}`
                              : ''}
                          </p>
                        )}
                      </div>
                      <span
                        className={cn(
                          'flex size-6 shrink-0 items-center justify-center rounded-full border',
                          selected ? 'border-brand-700 bg-brand-700 text-white' : 'border-slate-300 bg-white',
                        )}
                      >
                        {selected && <Check className="size-3.5" aria-hidden />}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex flex-col-reverse gap-2 pt-2 sm:flex-row sm:justify-between">
              <Button variant="secondary" onClick={() => setStep(1)}>
                <ArrowLeft aria-hidden />
                Back
              </Button>
              <Button size="lg" onClick={goNext}>
                Next: Sizes ({lines.length} selected)
                <ArrowRight aria-hidden />
              </Button>
            </div>
          </CardBody>
        </Card>
      )}

      {/* ---------------------------------------------------------- STEP 3 ---- */}
      {step === 3 && (
        <div className="space-y-4">
          <Alert tone="info">
            Enter any size format your business uses (e.g. <strong>M, L, XL</strong> · <strong>32, 34</strong> ·{' '}
            <strong>500g, 1kg</strong> · <strong>9W</strong>), or tap <strong>No size</strong> for single-size items.
            Leave quantity at <strong>0</strong> if you only want to register the item and generate its barcode.
          </Alert>

          {lines.map((line) => {
            const customVal = customSizeInputs[line.manufacturerId] ?? '';
            return (
              <Card key={line.manufacturerId}>
                <CardHeader
                  title={line.manufacturerName}
                  description={`Product: ${productName.trim()}`}
                  action={<Badge tone="brand">{line.variants.length} sizes</Badge>}
                />
                <CardBody className="space-y-4">
                  {/* Quick size input */}
                  <div className="flex flex-col gap-2 sm:flex-row">
                    <Input
                      value={customVal}
                      onChange={(e) =>
                        setCustomSizeInputs((prev) => ({ ...prev, [line.manufacturerId]: e.target.value }))
                      }
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          if (customVal.trim()) {
                            addSizeToLine(line.manufacturerId, customVal);
                            setCustomSizeInputs((prev) => ({ ...prev, [line.manufacturerId]: '' }));
                          }
                        }
                      }}
                      placeholder="Type a custom size (e.g. M, 42, 500ml) and press Add"
                      maxLength={40}
                      aria-label={`Custom size for ${line.manufacturerName}`}
                    />
                    <div className="flex gap-2">
                      <Button
                        type="button"
                        variant="secondary"
                        disabled={!customVal.trim()}
                        onClick={() => {
                          addSizeToLine(line.manufacturerId, customVal);
                          setCustomSizeInputs((prev) => ({ ...prev, [line.manufacturerId]: '' }));
                        }}
                      >
                        <Plus aria-hidden />
                        Add size
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        onClick={() => addSizeToLine(line.manufacturerId, '')}
                      >
                        No size
                      </Button>
                    </div>
                  </div>

                  {/* Saved shop size suggestions */}
                  {savedSizes.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {savedSizes.map((s) => {
                        const already = line.variants.some(
                          (v) => normalizeSize(v.size).toLowerCase() === s.toLowerCase(),
                        );
                        return (
                          <button
                            key={s}
                            type="button"
                            onClick={() => addSizeToLine(line.manufacturerId, s)}
                            disabled={already}
                            className={cn(
                              'rounded-full border px-3 py-1 text-xs font-medium transition-colors',
                              already
                                ? 'border-brand-200 bg-brand-50 text-brand-700 opacity-70'
                                : 'border-slate-300 bg-white text-slate-700 hover:border-brand-600 hover:bg-brand-50',
                            )}
                          >
                            {already ? `✓ ${s}` : `+ ${s}`}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Added size rows with quantity */}
                  {line.variants.length === 0 ? (
                    <p className="rounded-lg border border-dashed border-slate-300 py-5 text-center text-sm text-slate-500">
                      Add at least one size (or click &ldquo;No size&rdquo;) above.
                    </p>
                  ) : (
                    <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {line.variants.map((v) => (
                        <div
                          key={v.id}
                          className="flex flex-col gap-2 px-4 py-3 sm:flex-row sm:items-center sm:justify-between"
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="font-semibold text-slate-900">{v.size || 'No size'}</span>
                              {v.isExisting && (
                                <Badge tone="neutral">Existing · Stock: {v.existingQuantity ?? 0}</Badge>
                              )}
                            </div>
                            {v.existingBarcode && (
                              <p className="font-mono text-xs text-slate-400">Barcode: {v.existingBarcode}</p>
                            )}
                          </div>
                          <div className="flex items-center gap-2">
                            <label htmlFor={`qty-${v.id}`} className="text-xs font-medium text-slate-600">
                              Add Qty
                            </label>
                            <Input
                              id={`qty-${v.id}`}
                              type="number"
                              min={0}
                              max={100000}
                              inputMode="numeric"
                              className="h-9 w-24 text-center"
                              placeholder="0"
                              value={v.quantity}
                              onChange={(e) =>
                                updateVariant(line.manufacturerId, v.id, { quantity: e.target.value })
                              }
                            />
                            {!v.isExisting && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="icon"
                                className="size-9 text-slate-400 hover:text-red-600"
                                aria-label={`Remove size ${v.size || 'No size'}`}
                                onClick={() => removeVariant(line.manufacturerId, v.id)}
                              >
                                <Trash2 className="size-4" aria-hidden />
                              </Button>
                            )}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </CardBody>
              </Card>
            );
          })}

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            <Button variant="secondary" onClick={() => setStep(2)}>
              <ArrowLeft aria-hidden />
              Back
            </Button>
            <Button size="lg" onClick={goNext}>
              Next: Prices
              <ArrowRight aria-hidden />
            </Button>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------- STEP 4 ---- */}
      {step === 4 && (
        <div className="space-y-4">
          {lines.map((line) => {
            const linePricesReadOnly =
              line.isExistingLine && line.existingUniformPricing && !canEditExistingPrices;

            return (
              <Card key={line.manufacturerId}>
                <CardHeader
                  title={line.manufacturerName}
                  description={`Product: ${productName.trim()} · ${line.variants.length} ${
                    line.variants.length === 1 ? 'size' : 'sizes'
                  }`}
                />
                <CardBody className="space-y-4">
                  {/* Same price for all sizes toggle */}
                  <label className="flex cursor-pointer items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-3">
                    <input
                      type="checkbox"
                      className="mt-0.5 size-4 rounded border-slate-300 text-brand-700 focus:ring-brand-600"
                      checked={line.uniformPricing}
                      disabled={line.isExistingLine && !canEditExistingPrices}
                      onChange={(e) => {
                        const checked = e.target.checked;
                        updateLine(line.manufacturerId, (l) => ({
                          ...l,
                          uniformPricing: checked,
                        }));
                      }}
                    />
                    <div>
                      <p className="text-sm font-semibold text-slate-900">
                        Same price for all sizes under {line.manufacturerName}
                      </p>
                      <p className="text-xs text-slate-500">
                        Enter the price once here and it applies to every size of this product and manufacturer
                        (current and future). Updating it later keeps the same barcodes.
                      </p>
                    </div>
                  </label>

                  {line.uniformPricing ? (
                    <div className="space-y-3">
                      {linePricesReadOnly && (
                        <Alert tone="warning">
                          Prices for existing items can only be changed by the owner or a manager. You can still
                          add stock quantity or new sizes (they inherit this price).
                        </Alert>
                      )}
                      <div className="grid gap-4 sm:grid-cols-3">
                        <Field label="Cost / Purchase price (₹)" required={!linePricesReadOnly}>
                          {(p) => (
                            <Input
                              {...p}
                              type="number"
                              min={0}
                              step="0.01"
                              inputMode="decimal"
                              placeholder={linePricesReadOnly ? 'Hidden' : '0.00'}
                              disabled={linePricesReadOnly}
                              value={line.purchasePrice}
                              onChange={(e) =>
                                updateLine(line.manufacturerId, (l) => ({ ...l, purchasePrice: e.target.value }))
                              }
                            />
                          )}
                        </Field>
                        <Field label="Selling price (₹)" required>
                          {(p) => (
                            <Input
                              {...p}
                              type="number"
                              min={0}
                              step="0.01"
                              inputMode="decimal"
                              placeholder="0.00"
                              disabled={linePricesReadOnly}
                              value={line.sellingPrice}
                              onChange={(e) =>
                                updateLine(line.manufacturerId, (l) => ({ ...l, sellingPrice: e.target.value }))
                              }
                            />
                          )}
                        </Field>
                        <Field label="MRP (₹, optional)">
                          {(p) => (
                            <Input
                              {...p}
                              type="number"
                              min={0}
                              step="0.01"
                              inputMode="decimal"
                              placeholder="Optional"
                              disabled={linePricesReadOnly}
                              value={line.mrp}
                              onChange={(e) =>
                                updateLine(line.manufacturerId, (l) => ({ ...l, mrp: e.target.value }))
                              }
                            />
                          )}
                        </Field>
                      </div>
                      <p className="text-xs text-slate-500">
                        Applies to: {line.variants.map((v) => v.size || 'No size').join(', ')}
                      </p>
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100 rounded-lg border border-slate-200">
                      {line.variants.map((v) => {
                        const readOnly = v.isExisting && !canEditExistingPrices;
                        return (
                          <div key={v.id} className="space-y-3 p-4">
                            <div className="flex flex-wrap items-center justify-between gap-2">
                              <p className="font-semibold text-slate-900">
                                Size: {v.size || 'No size'}
                                <span className="ml-2 text-xs font-normal text-slate-500">
                                  Qty to add: {v.quantity || '0'}
                                </span>
                              </p>
                              {v.isExisting && (
                                <Badge tone="neutral">{readOnly ? 'Existing (read-only)' : 'Existing'}</Badge>
                              )}
                            </div>
                            <div className="grid gap-3 sm:grid-cols-3">
                              <Field label="Cost price (₹)" required={!readOnly}>
                                {(p) => (
                                  <Input
                                    {...p}
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    inputMode="decimal"
                                    placeholder={readOnly ? 'Hidden' : '0.00'}
                                    disabled={readOnly}
                                    value={v.purchasePrice}
                                    onChange={(e) =>
                                      updateVariant(line.manufacturerId, v.id, { purchasePrice: e.target.value })
                                    }
                                  />
                                )}
                              </Field>
                              <Field label="Selling price (₹)" required>
                                {(p) => (
                                  <Input
                                    {...p}
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    inputMode="decimal"
                                    placeholder="0.00"
                                    disabled={readOnly}
                                    value={v.sellingPrice}
                                    onChange={(e) =>
                                      updateVariant(line.manufacturerId, v.id, { sellingPrice: e.target.value })
                                    }
                                  />
                                )}
                              </Field>
                              <Field label="MRP (₹, optional)">
                                {(p) => (
                                  <Input
                                    {...p}
                                    type="number"
                                    min={0}
                                    step="0.01"
                                    inputMode="decimal"
                                    placeholder="Optional"
                                    disabled={readOnly}
                                    value={v.mrp}
                                    onChange={(e) =>
                                      updateVariant(line.manufacturerId, v.id, { mrp: e.target.value })
                                    }
                                  />
                                )}
                              </Field>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </CardBody>
              </Card>
            );
          })}

          <Card>
            <CardBody className="grid gap-4 sm:grid-cols-2">
              <Field label="Bill / Invoice reference (optional)">
                {(p) => (
                  <Input
                    {...p}
                    value={reference}
                    onChange={(e) => setReference(e.target.value)}
                    placeholder="e.g. INV-2026-042"
                    maxLength={100}
                  />
                )}
              </Field>
              <Field label="Notes (optional)">
                {(p) => (
                  <Input
                    {...p}
                    value={notes}
                    onChange={(e) => setNotes(e.target.value)}
                    placeholder="e.g. Morning delivery"
                    maxLength={500}
                  />
                )}
              </Field>
            </CardBody>
          </Card>

          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-between">
            <Button variant="secondary" onClick={() => setStep(3)} disabled={submitting}>
              <ArrowLeft aria-hidden />
              Back
            </Button>
            <Button size="lg" loading={submitting} onClick={() => void handleSaveEntry()}>
              <Barcode aria-hidden />
              Save stock & generate barcodes
            </Button>
          </div>
        </div>
      )}

      {/* ---------------------------------------------------------- STEP 5 ---- */}
      {step === 5 && result && (
        <div className="space-y-6">
          <Alert tone="success" title="Stock saved & barcodes ready">
            <strong>{result.product_name}</strong> — {result.items.length}{' '}
            {result.items.length === 1 ? 'variant' : 'variants'} saved in your database.
          </Alert>

          <div className="flex flex-wrap gap-2">
            <Button size="lg" onClick={() => setPrintOpen(true)}>
              <Printer aria-hidden />
              Print A4 barcode stickers
            </Button>
            <Button variant="secondary" size="lg" onClick={resetAll}>
              <Plus aria-hidden />
              Add another product
            </Button>
          </div>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {result.items.map((item) => (
              <Card key={item.variant_id} className="overflow-hidden">
                <div className="flex items-center justify-between border-b border-slate-100 bg-slate-50 px-4 py-2 text-xs">
                  <Badge tone={item.is_new ? 'brand' : 'neutral'}>
                    {item.is_new ? 'New barcode' : 'Existing item'}
                  </Badge>
                  <span className="font-medium text-slate-600">
                    +{item.quantity_added} · Bal: {item.new_balance}
                  </span>
                </div>
                <CardBody className="p-4">
                  <StickerCard
                    sticker={{
                      shopName: shop?.name ?? 'RetailFlow',
                      productName: item.product_name,
                      manufacturerName: item.manufacturer_name,
                      size: item.size,
                      sellingPrice: Number(item.selling_price),
                      mrp: item.mrp !== null ? Number(item.mrp) : null,
                      barcode: item.barcode,
                      sku: item.sku,
                    }}
                  />
                  <p className="mt-2 text-center font-mono text-[11px] text-slate-500">SKU: {item.sku}</p>
                </CardBody>
              </Card>
            ))}
          </div>

          <StickerPrintDialog open={printOpen} onOpenChange={setPrintOpen} items={printableItems} />
        </div>
      )}

      {/* Quick-add manufacturer dialog */}
      <ManufacturerDialog
        open={addMfrOpen}
        initialName={mfrSearch.trim()}
        onClose={() => setAddMfrOpen(false)}
        onSaved={(created) => {
          void queryClient.invalidateQueries({ queryKey: catalogKeys.manufacturers });
          if (created) {
            setLines((prev) => [
              ...prev,
              createLineFromManufacturer(created.id, created.name, undefined),
            ]);
            setMfrSearch('');
          }
        }}
      />
    </div>
  );
}
