import { useCallback, useEffect, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthProvider';
import type { PendingMovement } from './db';
import {
  discardPendingMovement,
  isNavigatorOnline,
  listPendingMovements,
  retryPendingMovement,
  syncPendingMovements,
} from './syncEngine';

export function useOnlineStatus(): boolean {
  const [online, setOnline] = useState<boolean>(isNavigatorOnline);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
    };
  }, []);

  return online;
}

export function useOfflineSync() {
  const { shop } = useAuth();
  const shopId = shop?.id;
  const online = useOnlineStatus();
  const queryClient = useQueryClient();

  const [queue, setQueue] = useState<PendingMovement[]>([]);
  const [syncing, setSyncing] = useState(false);

  const refreshQueue = useCallback(async () => {
    if (!shopId) {
      setQueue([]);
      return;
    }
    const items = await listPendingMovements(shopId);
    setQueue(items);
  }, [shopId]);

  const runSync = useCallback(
    async (silent = false) => {
      if (!shopId || !isNavigatorOnline()) return;
      setSyncing(true);
      try {
        const res = await syncPendingMovements(shopId);
        await refreshQueue();
        if (res.synced > 0) {
          if (!silent) {
            toast.success(`Synced ${res.synced} offline ${res.synced === 1 ? 'operation' : 'operations'}`);
          }
          void queryClient.invalidateQueries({ queryKey: ['inventory'] });
          void queryClient.invalidateQueries({ queryKey: ['dashboard'] });
          void queryClient.invalidateQueries({ queryKey: ['barcode-catalog'] });
        }
        if (res.conflicts > 0) {
          toast.warning(`${res.conflicts} offline ${res.conflicts === 1 ? 'operation needs' : 'operations need'} attention`);
        }
      } finally {
        setSyncing(false);
      }
    },
    [shopId, refreshQueue, queryClient],
  );

  useEffect(() => {
    void refreshQueue();
  }, [refreshQueue]);

  useEffect(() => {
    if (online && shopId) {
      void runSync(false);
    }
  }, [online, shopId, runSync]);

  const retryItem = useCallback(
    async (idempotencyKey: string) => {
      await retryPendingMovement(idempotencyKey);
      await runSync(false);
    },
    [runSync],
  );

  const discardItem = useCallback(
    async (idempotencyKey: string) => {
      await discardPendingMovement(idempotencyKey);
      await refreshQueue();
    },
    [refreshQueue],
  );

  const pendingCount = queue.filter((q) => q.status === 'pending' || q.status === 'syncing').length;
  const conflictCount = queue.filter((q) => q.status === 'conflict' || q.status === 'failed').length;

  return {
    online,
    queue,
    pendingCount,
    conflictCount,
    syncing,
    refreshQueue,
    runSync,
    retryItem,
    discardItem,
  };
}
