export interface Manufacturer {
  id: string;
  shop_id: string;
  name: string;
  phone: string | null;
  notes: string | null;
  is_active: boolean;
  created_at: string;
}

export interface Category {
  id: string;
  name: string;
  is_active: boolean;
  created_at: string;
}

export interface SizeOption {
  id: string;
  name: string;
  sort_order: number;
}

export interface ProductSummary {
  id: string;
  name: string;
  category_id: string | null;
  is_active: boolean;
}

/** Existing variant as returned by get_product_entry_context. */
export interface ContextVariant {
  id: string;
  size: string | null;
  sku: string;
  barcode: string | null;
  /** NULL for staff (cost prices are hidden). */
  purchase_price: number | null;
  selling_price: number;
  mrp: number | null;
  is_active: boolean;
  quantity: number;
}

export interface ContextLine {
  id: string;
  manufacturer_id: string;
  manufacturer_name: string;
  uniform_pricing: boolean;
  purchase_price: number | null;
  selling_price: number | null;
  mrp: number | null;
  variants: ContextVariant[];
}

export interface ProductEntryContext {
  product: { id: string; name: string; category_id: string | null; is_active: boolean };
  lines: ContextLine[];
}

export interface StockEntryResultItem {
  variant_id: string;
  product_name: string;
  manufacturer_name: string;
  size: string | null;
  sku: string;
  barcode: string;
  selling_price: number;
  mrp: number | null;
  quantity_added: number;
  new_balance: number;
  is_new: boolean;
}

export interface StockEntryResult {
  product_id: string;
  product_name: string;
  items: StockEntryResultItem[];
}

/** Request accepted by the create_stock_entry RPC. */
export interface StockEntryRequest {
  idempotency_key: string;
  product: { id: string } | { name: string; category_id: string | null };
  notes?: string | null;
  reference?: string | null;
  lines: Array<{
    manufacturer_id: string;
    uniform_pricing: boolean;
    purchase_price?: number;
    selling_price?: number;
    mrp?: number | null;
    variants: Array<{
      size: string | null;
      quantity: number;
      purchase_price?: number;
      selling_price?: number;
      mrp?: number | null;
    }>;
  }>;
}
