import { getSupabase } from '@/lib/supabase';
import type {
  Category,
  Manufacturer,
  ProductEntryContext,
  ProductSummary,
  SizeOption,
  StockEntryRequest,
  StockEntryResult,
} from '@/types/catalog';

export const catalogKeys = {
  manufacturers: ['manufacturers'] as const,
  categories: ['categories'] as const,
  sizes: ['size-options'] as const,
  productSearch: (term: string) => ['products', 'search', term] as const,
  productContext: (id: string) => ['products', 'context', id] as const,
};

/** Escapes characters that have meaning in PostgREST `ilike` filters. */
export function escapeLike(term: string): string {
  return term.replace(/[\\%_,()]/g, (c) => `\\${c}`);
}

// ------------------------------------------------------------ manufacturers --
export async function listManufacturers(): Promise<Manufacturer[]> {
  const { data, error } = await getSupabase()
    .from('manufacturers')
    .select('id, shop_id, name, phone, notes, is_active, created_at')
    .order('name');
  if (error) throw error;
  return (data ?? []) as Manufacturer[];
}

export async function createManufacturer(input: {
  name: string;
  phone?: string | null;
  notes?: string | null;
}): Promise<Manufacturer> {
  const { data, error } = await getSupabase()
    .from('manufacturers')
    .insert({ name: input.name.trim(), phone: input.phone ?? null, notes: input.notes ?? null })
    .select('id, shop_id, name, phone, notes, is_active, created_at')
    .single();
  if (error) throw error;
  return data as Manufacturer;
}

export async function updateManufacturer(
  id: string,
  patch: Partial<Pick<Manufacturer, 'name' | 'phone' | 'notes' | 'is_active'>>,
): Promise<void> {
  const { error } = await getSupabase().from('manufacturers').update(patch).eq('id', id);
  if (error) throw error;
}

// --------------------------------------------------------------- categories --
export async function listCategories(): Promise<Category[]> {
  const { data, error } = await getSupabase()
    .from('categories')
    .select('id, name, is_active, created_at')
    .order('name');
  if (error) throw error;
  return (data ?? []) as Category[];
}

export async function createCategory(name: string): Promise<void> {
  const { error } = await getSupabase().from('categories').insert({ name: name.trim() });
  if (error) throw error;
}

export async function updateCategory(id: string, patch: Partial<Pick<Category, 'name' | 'is_active'>>) {
  const { error } = await getSupabase().from('categories').update(patch).eq('id', id);
  if (error) throw error;
}

// -------------------------------------------------------------------- sizes --
export async function listSizes(): Promise<SizeOption[]> {
  const { data, error } = await getSupabase()
    .from('size_options')
    .select('id, name, sort_order')
    .order('sort_order')
    .order('name');
  if (error) throw error;
  return (data ?? []) as SizeOption[];
}

export async function createSizes(names: string[], startOrder = 0): Promise<void> {
  if (names.length === 0) return;
  const rows = names.map((name, i) => ({ name: name.trim(), sort_order: startOrder + i }));
  // Ignore names that already exist (unique per shop, case-insensitive).
  const { error } = await getSupabase().from('size_options').upsert(rows, { ignoreDuplicates: true });
  if (error) throw error;
}

export async function deleteSize(id: string): Promise<void> {
  const { error } = await getSupabase().from('size_options').delete().eq('id', id);
  if (error) throw error;
}

export async function updateSizeOrder(id: string, sortOrder: number): Promise<void> {
  const { error } = await getSupabase().from('size_options').update({ sort_order: sortOrder }).eq('id', id);
  if (error) throw error;
}

// ----------------------------------------------------------------- products --
export async function searchProducts(term: string): Promise<ProductSummary[]> {
  const q = term.trim();
  let query = getSupabase().from('products').select('id, name, category_id, is_active').eq('is_active', true);
  if (q) query = query.ilike('name', `%${escapeLike(q)}%`);
  const { data, error } = await query.order('name').limit(8);
  if (error) throw error;
  return (data ?? []) as ProductSummary[];
}

export async function getProductEntryContext(productId: string): Promise<ProductEntryContext> {
  const { data, error } = await getSupabase().rpc('get_product_entry_context', { p_product_id: productId });
  if (error) throw error;
  return data as ProductEntryContext;
}

export async function createStockEntry(request: StockEntryRequest): Promise<StockEntryResult> {
  const { data, error } = await getSupabase().rpc('create_stock_entry', { p_entry: request });
  if (error) throw error;
  return data as StockEntryResult;
}
