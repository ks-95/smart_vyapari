import type { ContextLine, ProductEntryContext, StockEntryRequest } from '@/types/catalog';

export interface VariantDraft {
  id: string;
  /** Empty string means "no size" (supported for any retail product). */
  size: string;
  quantity: string;
  purchasePrice: string;
  sellingPrice: string;
  mrp: string;
  /** True when this size already exists in the DB for this product+manufacturer. */
  isExisting: boolean;
  existingQuantity?: number;
  existingBarcode?: string | null;
  existingPurchasePrice?: number | null;
  existingSellingPrice?: number;
  existingMrp?: number | null;
}

export interface ManufacturerLineDraft {
  manufacturerId: string;
  manufacturerName: string;
  /** When true, one price applies to ALL sizes under this product + manufacturer. */
  uniformPricing: boolean;
  purchasePrice: string;
  sellingPrice: string;
  mrp: string;
  isExistingLine: boolean;
  existingUniformPricing?: boolean;
  existingPurchasePrice?: number | null;
  existingSellingPrice?: number | null;
  existingMrp?: number | null;
  variants: VariantDraft[];
}

export interface DraftValidationResult {
  valid: boolean;
  errors: Record<string, string>;
  firstError: string | null;
}

let uidCounter = 1;
export function nextDraftId(prefix = 'row'): string {
  uidCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${uidCounter}`;
}

export function normalizeSize(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function parseOptionalNumber(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const n = Number(trimmed);
  return Number.isFinite(n) ? n : NaN;
}

export function parseQuantity(raw: string): number {
  const trimmed = raw.trim();
  if (!trimmed) return 0;
  const n = Number(trimmed);
  if (!Number.isInteger(n)) return NaN;
  return n;
}

export function createEmptyVariant(size = ''): VariantDraft {
  return {
    id: nextDraftId('var'),
    size,
    quantity: '',
    purchasePrice: '',
    sellingPrice: '',
    mrp: '',
    isExisting: false,
  };
}

export function createLineFromManufacturer(
  manufacturerId: string,
  manufacturerName: string,
  existing?: ContextLine,
): ManufacturerLineDraft {
  if (!existing) {
    return {
      manufacturerId,
      manufacturerName,
      uniformPricing: true,
      purchasePrice: '',
      sellingPrice: '',
      mrp: '',
      isExistingLine: false,
      variants: [],
    };
  }

  return {
    manufacturerId,
    manufacturerName,
    uniformPricing: existing.uniform_pricing,
    purchasePrice: existing.purchase_price !== null ? String(existing.purchase_price) : '',
    sellingPrice: existing.selling_price !== null ? String(existing.selling_price) : '',
    mrp: existing.mrp !== null ? String(existing.mrp) : '',
    isExistingLine: true,
    existingUniformPricing: existing.uniform_pricing,
    existingPurchasePrice: existing.purchase_price,
    existingSellingPrice: existing.selling_price,
    existingMrp: existing.mrp,
    variants: existing.variants.map((v) => ({
      id: nextDraftId('var'),
      size: v.size ?? '',
      quantity: '',
      purchasePrice: v.purchase_price !== null ? String(v.purchase_price) : '',
      sellingPrice: String(v.selling_price),
      mrp: v.mrp !== null ? String(v.mrp) : '',
      isExisting: true,
      existingQuantity: v.quantity,
      existingBarcode: v.barcode,
      existingPurchasePrice: v.purchase_price,
      existingSellingPrice: v.selling_price,
      existingMrp: v.mrp,
    })),
  };
}

export function findExistingLine(
  context: ProductEntryContext | null,
  manufacturerId: string,
): ContextLine | undefined {
  return context?.lines.find((l) => l.manufacturer_id === manufacturerId);
}

/** Validates a price triple (purchase, selling, optional MRP). */
function validatePriceTriple(
  prefix: string,
  label: string,
  purchaseRaw: string,
  sellingRaw: string,
  mrpRaw: string,
  required: boolean,
  errors: Record<string, string>,
) {
  const p = parseOptionalNumber(purchaseRaw);
  const s = parseOptionalNumber(sellingRaw);
  const m = parseOptionalNumber(mrpRaw);

  if (Number.isNaN(p) || (p !== null && p < 0)) {
    errors[`${prefix}.purchase`] = `${label}: enter a valid cost price (0 or more).`;
  } else if (required && p === null) {
    errors[`${prefix}.purchase`] = `${label}: enter cost price.`;
  }

  if (Number.isNaN(s) || (s !== null && s < 0)) {
    errors[`${prefix}.selling`] = `${label}: enter a valid selling price (0 or more).`;
  } else if (required && s === null) {
    errors[`${prefix}.selling`] = `${label}: enter selling price.`;
  }

  if (Number.isNaN(m) || (m !== null && m < 0)) {
    errors[`${prefix}.mrp`] = `${label}: enter a valid MRP (0 or more).`;
  } else if (m !== null && s !== null && !Number.isNaN(s) && s > m) {
    errors[`${prefix}.mrp`] = `${label}: selling price cannot be higher than MRP.`;
  }
}

export function validateLinesForPricing(
  lines: ManufacturerLineDraft[],
  canEditExistingPrices: boolean,
): DraftValidationResult {
  const errors: Record<string, string> = {};

  if (lines.length === 0) {
    errors.lines = 'Select at least one manufacturer.';
  }

  for (const line of lines) {
    const lineKey = `line.${line.manufacturerId}`;
    if (line.variants.length === 0) {
      errors[`${lineKey}.variants`] = `Add at least one size (or "No size") for ${line.manufacturerName}.`;
      continue;
    }

    const seen = new Set<string>();
    for (const v of line.variants) {
      const norm = normalizeSize(v.size).toLowerCase();
      if (seen.has(norm)) {
        errors[`${lineKey}.variants`] = `Duplicate size "${v.size || 'No size'}" under ${line.manufacturerName}.`;
      }
      seen.add(norm);

      const qty = parseQuantity(v.quantity);
      if (Number.isNaN(qty) || qty < 0 || qty > 100000) {
        errors[`var.${v.id}.qty`] = `Enter a whole quantity between 0 and 100000 for ${v.size || 'No size'}.`;
      }
    }

    const needsLinePrice =
      line.uniformPricing && (!line.isExistingLine || !line.existingUniformPricing);

    if (line.uniformPricing) {
      const shouldValidatePrices =
        needsLinePrice ||
        canEditExistingPrices ||
        line.purchasePrice.trim() !== '' ||
        line.sellingPrice.trim() !== '';

      if (shouldValidatePrices) {
        validatePriceTriple(
          lineKey,
          line.manufacturerName,
          line.purchasePrice,
          line.sellingPrice,
          line.mrp,
          needsLinePrice,
          errors,
        );
      }
    } else {
      for (const v of line.variants) {
        const sizeLabel = `${line.manufacturerName} (${v.size || 'No size'})`;
        const requireVariantPrice = !v.isExisting;
        const canTouch = requireVariantPrice || canEditExistingPrices;
        if (canTouch) {
          validatePriceTriple(
            `var.${v.id}`,
            sizeLabel,
            v.purchasePrice,
            v.sellingPrice,
            v.mrp,
            requireVariantPrice,
            errors,
          );
        }
      }
    }
  }

  const firstError = Object.values(errors)[0] ?? null;
  return { valid: Object.keys(errors).length === 0, errors, firstError };
}

/** Builds the exact JSON payload expected by public.create_stock_entry(). */
export function buildStockEntryPayload(params: {
  idempotencyKey: string;
  selectedProductId: string | null;
  productName: string;
  categoryId: string | null;
  reference: string;
  notes: string;
  lines: ManufacturerLineDraft[];
  canEditExistingPrices: boolean;
}): StockEntryRequest {
  const {
    idempotencyKey,
    selectedProductId,
    productName,
    categoryId,
    reference,
    notes,
    lines,
    canEditExistingPrices,
  } = params;

  const product = selectedProductId
    ? { id: selectedProductId }
    : { name: productName.trim().replace(/\s+/g, ' '), category_id: categoryId || null };

  return {
    idempotency_key: idempotencyKey,
    product,
    reference: reference.trim() || null,
    notes: notes.trim() || null,
    lines: lines.map((line) => {
      const sendLinePrices =
        line.uniformPricing &&
        (!line.isExistingLine || !line.existingUniformPricing || canEditExistingPrices);

      const linePayload: StockEntryRequest['lines'][number] = {
        manufacturer_id: line.manufacturerId,
        uniform_pricing: line.uniformPricing,
        variants: line.variants.map((v) => {
          const normSize = normalizeSize(v.size);
          const item: StockEntryRequest['lines'][number]['variants'][number] = {
            size: normSize || null,
            quantity: parseQuantity(v.quantity) || 0,
          };

          if (!line.uniformPricing) {
            const sendVariantPrices = !v.isExisting || canEditExistingPrices;
            if (sendVariantPrices) {
              const p = parseOptionalNumber(v.purchasePrice);
              const s = parseOptionalNumber(v.sellingPrice);
              const m = parseOptionalNumber(v.mrp);
              if (p !== null && !Number.isNaN(p)) item.purchase_price = p;
              if (s !== null && !Number.isNaN(s)) item.selling_price = s;
              if (m !== null && !Number.isNaN(m)) item.mrp = m;
              else if (v.mrp.trim() === '' && canEditExistingPrices) item.mrp = null;
            }
          }

          return item;
        }),
      };

      if (sendLinePrices) {
        const lp = parseOptionalNumber(line.purchasePrice);
        const ls = parseOptionalNumber(line.sellingPrice);
        const lm = parseOptionalNumber(line.mrp);
        if (lp !== null && !Number.isNaN(lp)) linePayload.purchase_price = lp;
        if (ls !== null && !Number.isNaN(ls)) linePayload.selling_price = ls;
        if (lm !== null && !Number.isNaN(lm)) linePayload.mrp = lm;
        else if (line.mrp.trim() === '' && canEditExistingPrices) linePayload.mrp = null;
      }

      return linePayload;
    }),
  };
}
