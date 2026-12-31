import { getSupabase } from '@/lib/supabase';

export type MovementType = 'purchase' | 'sale' | 'return' | 'damaged' | 'adjustment';

export interface BarcodeVariant {
  variant_id: string;
  product_id: string;
  product_name: string;
  category_name: string | null;
  manufacturer_id: string;
  manufacturer_name: string;
  size: string | null;
  sku: string;
  barcode: string;
  selling_price: number;
  mrp: number | null;
  uniform_pricing: boolean;
  is_active: boolean;
  quantity: number;
}

export interface RecordedMovement {
  id: string;
  variant_id: string;
  movement_type: MovementType;
  quantity_delta: number;
  previous_balance: number;
  new_balance: number;
  created_at: string;
}

export const barcodeKeys = {
  catalog: (search: string) => ['barcode-catalog', search] as const,
};

export async function lookupVariantByBarcode(code: string): Promise<BarcodeVariant | null> {
  const { data, error } = await getSupabase().rpc('lookup_variant_by_barcode', {
    p_barcode: code.trim(),
  });
  if (error) throw error;
  return (data as BarcodeVariant | null) ?? null;
}

export async function listBarcodeCatalog(search = '', limit = 150): Promise<BarcodeVariant[]> {
  const { data, error } = await getSupabase().rpc('list_barcode_catalog', {
    p_search: search.trim() || null,
    p_limit: limit,
  });
  if (error) throw error;
  return (data as BarcodeVariant[]) ?? [];
}

export async function recordStockMovement(params: {
  variantId: string;
  movementType: MovementType;
  quantity: number;
  notes?: string | null;
  reference?: string | null;
  idempotencyKey: string;
}): Promise<RecordedMovement> {
  const { data, error } = await getSupabase().rpc('record_stock_movement', {
    p_variant_id: params.variantId,
    p_movement_type: params.movementType,
    p_quantity: params.quantity,
    p_notes: params.notes?.trim() || null,
    p_reference: params.reference?.trim() || null,
    p_idempotency_key: params.idempotencyKey,
    p_client_created_at: new Date().toISOString(),
  });
  if (error) throw error;
  return data as RecordedMovement;
}
