import { getSupabase } from '@/lib/supabase';
import { toUserMessage } from '@/lib/errors';
import type { MovementType } from '@/features/barcode/api';
import { offlineDb, type CachedVariant, type PendingMovement } from './db';

export function isNavigatorOnline(): boolean {
  return typeof navigator === 'undefined' ? true : navigator.onLine;
}

export async function cacheVariantsForShop(
  shopId: string,
  items: Array<Omit<CachedVariant, 'shop_id' | 'is_active'> & { is_active?: boolean }>,
): Promise<void> {
  if (items.length === 0) return;
  const rows: CachedVariant[] = items.map((item) => ({
    ...item,
    shop_id: shopId,
    is_active: item.is_active ?? true,
  }));
  await offlineDb.cachedVariants.bulkPut(rows);
}

export async function findCachedVariantByBarcode(
  shopId: string,
  barcode: string,
): Promise<CachedVariant | null> {
  const code = barcode.trim();
  if (!code) return null;
  const match = await offlineDb.cachedVariants
    .where('barcode')
    .equals(code)
    .and((v) => v.shop_id === shopId)
    .first();
  return match ?? null;
}

export async function listCachedInventory(shopId: string, search = ''): Promise<CachedVariant[]> {
  const q = search.trim().toLowerCase();
  const rows = await offlineDb.cachedVariants.where('shop_id').equals(shopId).toArray();
  const filtered = q
    ? rows.filter(
        (r) =>
          r.product_name.toLowerCase().includes(q) ||
          r.manufacturer_name.toLowerCase().includes(q) ||
          (r.category_name?.toLowerCase().includes(q) ?? false) ||
          (r.size?.toLowerCase().includes(q) ?? false) ||
          r.sku.toLowerCase().includes(q) ||
          (r.barcode?.toLowerCase().includes(q) ?? false),
      )
    : rows;
  return filtered.sort((a, b) => a.product_name.localeCompare(b.product_name));
}

export async function queueOfflineMovement(params: {
  shopId: string;
  variantId: string;
  itemLabel: string;
  movementType: MovementType;
  quantity: number;
  notes?: string | null;
  reference?: string | null;
  idempotencyKey: string;
}): Promise<PendingMovement> {
  const row: PendingMovement = {
    idempotency_key: params.idempotencyKey,
    shop_id: params.shopId,
    variant_id: params.variantId,
    item_label: params.itemLabel,
    movement_type: params.movementType,
    quantity: params.quantity,
    notes: params.notes?.trim() || null,
    reference: params.reference?.trim() || null,
    client_created_at: new Date().toISOString(),
    status: 'pending',
    error_message: null,
  };
  await offlineDb.pendingMovements.put(row);
  return row;
}

export async function listPendingMovements(shopId: string): Promise<PendingMovement[]> {
  const rows = await offlineDb.pendingMovements.where('shop_id').equals(shopId).toArray();
  return rows.sort((a, b) => a.client_created_at.localeCompare(b.client_created_at));
}

export async function discardPendingMovement(idempotencyKey: string): Promise<void> {
  await offlineDb.pendingMovements.delete(idempotencyKey);
}

export async function retryPendingMovement(idempotencyKey: string): Promise<void> {
  await offlineDb.pendingMovements.update(idempotencyKey, {
    status: 'pending',
    error_message: null,
  });
}

function isNetworkFailure(err: unknown): boolean {
  const msg = err instanceof Error ? err.message : String(err ?? '');
  return /failed to fetch|networkerror|network request failed|load failed/i.test(msg);
}

export interface SyncSummary {
  synced: number;
  conflicts: number;
  remaining: number;
}

let activeSync: Promise<SyncSummary> | null = null;

/**
 * Replays queued offline stock movements in chronological order.
 * Server-side validation & idempotency keys are authoritative:
 * - Successful items are removed from the queue.
 * - Business/stock conflicts (e.g. negative stock) are marked `conflict` for user review.
 * - Network drops stop cleanly and leave remaining items `pending`.
 */
export function syncPendingMovements(shopId: string): Promise<SyncSummary> {
  if (activeSync) return activeSync;

  activeSync = (async () => {
    const queue = (await listPendingMovements(shopId)).filter((m) => m.status === 'pending');
    let synced = 0;
    let conflicts = 0;

    for (const item of queue) {
      if (!isNavigatorOnline()) break;

      await offlineDb.pendingMovements.update(item.idempotency_key, { status: 'syncing' });

      try {
        const { error } = await getSupabase().rpc('record_stock_movement', {
          p_variant_id: item.variant_id,
          p_movement_type: item.movement_type,
          p_quantity: item.quantity,
          p_notes: item.notes,
          p_reference: item.reference,
          p_idempotency_key: item.idempotency_key,
          p_client_created_at: item.client_created_at,
        });

        if (error) {
          if (isNetworkFailure(error)) {
            await offlineDb.pendingMovements.update(item.idempotency_key, { status: 'pending' });
            break;
          }
          conflicts += 1;
          await offlineDb.pendingMovements.update(item.idempotency_key, {
            status: 'conflict',
            error_message: toUserMessage(error),
          });
          continue;
        }

        await offlineDb.pendingMovements.delete(item.idempotency_key);
        synced += 1;
      } catch (err) {
        if (isNetworkFailure(err)) {
          await offlineDb.pendingMovements.update(item.idempotency_key, { status: 'pending' });
          break;
        }
        conflicts += 1;
        await offlineDb.pendingMovements.update(item.idempotency_key, {
          status: 'failed',
          error_message: toUserMessage(err),
        });
      }
    }

    const remaining = (await listPendingMovements(shopId)).length;
    return { synced, conflicts, remaining };
  })().finally(() => {
    activeSync = null;
  });

  return activeSync;
}
