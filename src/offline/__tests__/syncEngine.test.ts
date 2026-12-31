import { describe, expect, it, vi, beforeEach } from 'vitest';
import type { PendingMovement } from '@/offline/db';

const store = new Map<string, PendingMovement>();
const rpcMock = vi.fn();

vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({ rpc: rpcMock }),
}));

vi.mock('@/offline/db', () => ({
  offlineDb: {
    pendingMovements: {
      put: async (row: PendingMovement) => {
        store.set(row.idempotency_key, row);
      },
      where: () => ({
        equals: (shopId: string) => ({
          toArray: async () => [...store.values()].filter((r) => r.shop_id === shopId),
        }),
      }),
      update: async (key: string, patch: Partial<PendingMovement>) => {
        const cur = store.get(key);
        if (cur) store.set(key, { ...cur, ...patch });
      },
      delete: async (key: string) => {
        store.delete(key);
      },
    },
    cachedVariants: {
      bulkPut: async () => {},
    },
  },
}));

import {
  discardPendingMovement,
  listPendingMovements,
  queueOfflineMovement,
  retryPendingMovement,
  syncPendingMovements,
} from '@/offline/syncEngine';

describe('offline syncEngine', () => {
  beforeEach(() => {
    store.clear();
    rpcMock.mockReset();
  });

  it('queues and syncs pending movements in chronological order', async () => {
    await queueOfflineMovement({
      shopId: 'shop-1',
      variantId: 'var-1',
      itemLabel: 'Cotton Shirt (M)',
      movementType: 'sale',
      quantity: 2,
      idempotencyKey: 'key-1',
    });

    rpcMock.mockResolvedValue({ error: null });

    const res = await syncPendingMovements('shop-1');
    expect(res).toEqual({ synced: 1, conflicts: 0, remaining: 0 });
    expect(rpcMock).toHaveBeenCalledWith('record_stock_movement', expect.objectContaining({
      p_variant_id: 'var-1',
      p_movement_type: 'sale',
      p_quantity: 2,
      p_idempotency_key: 'key-1',
    }));
  });

  it('marks server stock conflicts without deleting them and supports retry/discard', async () => {
    await queueOfflineMovement({
      shopId: 'shop-1',
      variantId: 'var-1',
      itemLabel: 'Cotton Shirt (M)',
      movementType: 'sale',
      quantity: 50,
      idempotencyKey: 'key-conflict',
    });

    rpcMock.mockResolvedValueOnce({ error: { message: 'Not enough stock: 4 available, 50 requested' } });

    const res = await syncPendingMovements('shop-1');
    expect(res).toEqual({ synced: 0, conflicts: 1, remaining: 1 });

    const list = await listPendingMovements('shop-1');
    expect(list[0]?.status).toBe('conflict');
    expect(list[0]?.error_message).toContain('Not enough stock');

    await retryPendingMovement('key-conflict');
    expect((await listPendingMovements('shop-1'))[0]?.status).toBe('pending');

    await discardPendingMovement('key-conflict');
    expect(await listPendingMovements('shop-1')).toHaveLength(0);
  });
});
