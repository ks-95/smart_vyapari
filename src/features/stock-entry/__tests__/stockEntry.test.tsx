import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import {
  buildStockEntryPayload,
  createEmptyVariant,
  createLineFromManufacturer,
  validateLinesForPricing,
} from '@/features/stock-entry/entryModel';
import { StickerCard } from '@/features/barcode/StickerCard';
import { escapeLike } from '@/features/catalog/api';

describe('stock entry model', () => {
  it('validates uniform pricing across all sizes under the same product & manufacturer', () => {
    const line = createLineFromManufacturer('m1', 'Alpha Mills');
    line.uniformPricing = true;
    line.purchasePrice = '250';
    line.sellingPrice = '499';
    line.mrp = '599';
    line.variants = [
      { ...createEmptyVariant('M'), quantity: '10' },
      { ...createEmptyVariant('L'), quantity: '5' },
    ];

    const res = validateLinesForPricing([line], true);
    expect(res.valid).toBe(true);

    const payload = buildStockEntryPayload({
      idempotencyKey: '11111111-1111-1111-1111-111111111111',
      selectedProductId: null,
      productName: '  Cotton   Shirt  ',
      categoryId: null,
      reference: 'INV-1',
      notes: '',
      lines: [line],
      canEditExistingPrices: true,
    });

    expect(payload.product).toEqual({ name: 'Cotton Shirt', category_id: null });
    expect(payload.lines[0]?.uniform_pricing).toBe(true);
    expect(payload.lines[0]?.selling_price).toBe(499);
    expect(payload.lines[0]?.purchase_price).toBe(250);
    expect(payload.lines[0]?.variants).toEqual([
      { size: 'M', quantity: 10 },
      { size: 'L', quantity: 5 },
    ]);
  });

  it('rejects selling price above MRP and duplicate sizes', () => {
    const line = createLineFromManufacturer('m1', 'Alpha Mills');
    line.uniformPricing = true;
    line.purchasePrice = '100';
    line.sellingPrice = '600';
    line.mrp = '500';
    line.variants = [createEmptyVariant('M'), createEmptyVariant(' m ')];

    const res = validateLinesForPricing([line], true);
    expect(res.valid).toBe(false);
    expect(res.errors['line.m1.variants']).toContain('Duplicate size');
    expect(res.errors['line.m1.mrp']).toContain('higher than MRP');
  });

  it('supports per-size pricing and products without a size', () => {
    const line = createLineFromManufacturer('m2', 'Beta Supply');
    line.uniformPricing = false;
    const v = createEmptyVariant('');
    v.quantity = '12';
    v.purchasePrice = '60';
    v.sellingPrice = '99.5';
    line.variants = [v];

    const res = validateLinesForPricing([line], true);
    expect(res.valid).toBe(true);

    const payload = buildStockEntryPayload({
      idempotencyKey: '22222222-2222-2222-2222-222222222222',
      selectedProductId: 'p1',
      productName: 'LED Bulb',
      categoryId: null,
      reference: '',
      notes: '',
      lines: [line],
      canEditExistingPrices: true,
    });
    expect(payload.product).toEqual({ id: 'p1' });
    expect(payload.lines[0]?.variants[0]).toEqual({
      size: null,
      quantity: 12,
      purchase_price: 60,
      selling_price: 99.5,
      mrp: null,
    });
  });

  it('does not send existing prices when staff adds stock', () => {
    const line = createLineFromManufacturer('m1', 'Alpha Mills', {
      id: 'l1',
      manufacturer_id: 'm1',
      manufacturer_name: 'Alpha Mills',
      uniform_pricing: true,
      purchase_price: null,
      selling_price: 499,
      mrp: 599,
      variants: [
        {
          id: 'v1',
          size: 'M',
          sku: 'COT-M-000001',
          barcode: '200000000001',
          purchase_price: null,
          selling_price: 499,
          mrp: 599,
          is_active: true,
          quantity: 10,
        },
      ],
    });
    line.variants[0]!.quantity = '4';

    const check = validateLinesForPricing([line], false);
    expect(check.valid).toBe(true);

    const payload = buildStockEntryPayload({
      idempotencyKey: '33333333-3333-3333-3333-333333333333',
      selectedProductId: 'p1',
      productName: 'Cotton Shirt',
      categoryId: null,
      reference: '',
      notes: '',
      lines: [line],
      canEditExistingPrices: false,
    });
    expect(payload.lines[0]?.selling_price).toBeUndefined();
    expect(payload.lines[0]?.purchase_price).toBeUndefined();
  });

  it('escapes PostgREST ilike wildcards', () => {
    expect(escapeLike('100%_cotton(a,b)')).toBe('100\\%\\_cotton\\(a\\,b\\)');
  });
});

describe('StickerCard output sequence', () => {
  it('renders Shop → Product → Manufacturer → Size → Price → Barcode in order', () => {
    const { container } = render(
      <StickerCard
        sticker={{
          shopName: 'Lakshmi Retail',
          productName: 'Cotton Shirt',
          manufacturerName: 'Alpha Mills',
          size: 'L',
          sellingPrice: 499,
          barcode: '200000000001',
        }}
      />,
    );

    const text = container.textContent ?? '';
    const idxShop = text.indexOf('Lakshmi Retail');
    const idxProduct = text.indexOf('Cotton Shirt');
    const idxMfr = text.indexOf('Alpha Mills');
    const idxSize = text.indexOf('L', idxMfr);
    const idxPrice = text.indexOf('499.00');
    const barcodeEl = screen.getByRole('img', { name: /Barcode 200000000001/i });

    expect(idxShop).toBeGreaterThanOrEqual(0);
    expect(idxProduct).toBeGreaterThan(idxShop);
    expect(idxMfr).toBeGreaterThan(idxProduct);
    expect(idxSize).toBeGreaterThan(idxMfr);
    expect(idxPrice).toBeGreaterThan(idxSize);
    expect(barcodeEl).toBeInTheDocument();
  });
});
