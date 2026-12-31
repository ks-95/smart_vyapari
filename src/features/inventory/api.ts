import { getSupabase } from '@/lib/supabase';
import type { MovementType } from '@/features/barcode/api';

export interface InventoryItem {
  variant_id: string;
  product_id: string;
  product_name: string;
  category_id: string | null;
  category_name: string | null;
  manufacturer_id: string;
  manufacturer_name: string;
  size: string | null;
  sku: string;
  barcode: string | null;
  /** NULL for staff (cost prices are hidden). */
  purchase_price: number | null;
  selling_price: number;
  mrp: number | null;
  uniform_pricing: boolean;
  quantity: number;
  is_low_stock: boolean;
  updated_at: string;
}

export interface VariantMovement {
  id: string;
  movement_type: MovementType | 'opening';
  quantity_delta: number;
  previous_balance: number;
  new_balance: number;
  performed_by: string;
  performed_by_name: string;
  notes: string | null;
  reference: string | null;
  created_at: string;
}

export interface DashboardSummary {
  days: number;
  low_stock_threshold: number;
  total_variants: number;
  total_units: number;
  total_cost_value: number | null;
  total_selling_value: number | null;
  low_stock_count: number;
  sales_units: number;
  sales_revenue: number | null;
  purchase_units: number;
  low_stock_items: Array<{
    variant_id: string;
    product_name: string;
    manufacturer_name: string;
    size: string | null;
    sku: string;
    quantity: number;
    selling_price: number;
  }>;
  recently_added: Array<{
    variant_id: string;
    product_name: string;
    manufacturer_name: string;
    size: string | null;
    selling_price: number;
    quantity: number;
    created_at: string;
  }>;
  recent_movements: Array<{
    id: string;
    product_name: string;
    manufacturer_name: string;
    size: string | null;
    movement_type: MovementType | 'opening';
    quantity_delta: number;
    new_balance: number;
    performed_by_name: string;
    created_at: string;
  }>;
  daily_movements: Array<{
    date: string;
    stock_in: number;
    stock_out: number;
  }>;
}

export interface MovementReportRow {
  id: string;
  product_name: string;
  manufacturer_name: string;
  size: string | null;
  sku: string;
  movement_type: MovementType | 'opening';
  quantity_delta: number;
  previous_balance: number;
  new_balance: number;
  performed_by_name: string;
  reference: string | null;
  notes: string | null;
  created_at: string;
}

export interface AuditLogRow {
  id: number;
  actor_name: string;
  action: string;
  entity_type: string | null;
  entity_id: string | null;
  details: Record<string, unknown>;
  created_at: string;
}

export const inventoryKeys = {
  list: (filters: Record<string, unknown>) => ['inventory', filters] as const,
  movements: (variantId: string) => ['variant-movements', variantId] as const,
  dashboard: (days: number) => ['dashboard', days] as const,
  movementReport: (days: number, type: string) => ['reports', 'movements', days, type] as const,
  auditLogs: (prefix: string) => ['reports', 'audit', prefix] as const,
};

export async function listInventory(filters: {
  search?: string;
  categoryId?: string;
  manufacturerId?: string;
  size?: string;
  lowStockOnly?: boolean;
}): Promise<InventoryItem[]> {
  const { data, error } = await getSupabase().rpc('list_inventory', {
    p_search: filters.search?.trim() || null,
    p_category_id: filters.categoryId || null,
    p_manufacturer_id: filters.manufacturerId || null,
    p_size: filters.size?.trim() || null,
    p_low_stock_only: Boolean(filters.lowStockOnly),
    p_limit: 250,
  });
  if (error) throw error;
  return (data as InventoryItem[]) ?? [];
}

export async function getVariantMovements(variantId: string): Promise<VariantMovement[]> {
  const { data, error } = await getSupabase().rpc('get_variant_movements', {
    p_variant_id: variantId,
    p_limit: 100,
  });
  if (error) throw error;
  return (data as VariantMovement[]) ?? [];
}

export async function getDashboardSummary(days: number): Promise<DashboardSummary> {
  const { data, error } = await getSupabase().rpc('get_dashboard_summary', { p_days: days });
  if (error) throw error;
  return data as DashboardSummary;
}

export async function getStockMovementsReport(
  days: number,
  type?: MovementType | 'opening' | '',
): Promise<MovementReportRow[]> {
  const { data, error } = await getSupabase().rpc('get_stock_movements_report', {
    p_days: days,
    p_type: type || null,
    p_limit: 500,
  });
  if (error) throw error;
  return (data as MovementReportRow[]) ?? [];
}

export async function getAuditLogsReport(actionPrefix = ''): Promise<AuditLogRow[]> {
  const { data, error } = await getSupabase().rpc('get_audit_logs_report', {
    p_action_prefix: actionPrefix.trim() || null,
    p_limit: 200,
  });
  if (error) throw error;
  return (data as AuditLogRow[]) ?? [];
}
