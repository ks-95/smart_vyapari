import { useState } from 'react';
import { AlertTriangle, CloudOff, RefreshCw, Trash2, Wifi } from 'lucide-react';
import { useOfflineSync } from '@/offline/useOfflineSync';
import { formatDateTime } from '@/lib/format';
import { Alert, Badge } from '@/components/ui/Primitives';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';

/**
 * Compact connectivity & offline-sync indicator shown in the AppShell.
 * Clicking it opens the sync queue & conflict resolution dialog.
 */
export function SyncIndicator() {
  const { online, queue, pendingCount, conflictCount, syncing, runSync, retryItem, discardItem } =
    useOfflineSync();
  const [open, setOpen] = useState(false);

  const hasIssues = !online || pendingCount > 0 || conflictCount > 0;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="inline-flex items-center gap-1.5 rounded-full border border-slate-200 bg-white px-2.5 py-1 text-xs font-medium text-slate-700 shadow-xs hover:bg-slate-50"
        title="Connection & offline sync status"
      >
        {!online ? (
          <>
            <CloudOff className="size-3.5 text-amber-600" aria-hidden />
            <span className="text-amber-700">Offline</span>
          </>
        ) : conflictCount > 0 ? (
          <>
            <AlertTriangle className="size-3.5 text-red-600" aria-hidden />
            <span className="text-red-700">{conflictCount} sync issue</span>
          </>
        ) : pendingCount > 0 ? (
          <>
            <RefreshCw className={`size-3.5 text-brand-700 ${syncing ? 'animate-spin' : ''}`} aria-hidden />
            <span className="text-brand-800">{pendingCount} pending</span>
          </>
        ) : (
          <>
            <Wifi className="size-3.5 text-emerald-600" aria-hidden />
            <span className="hidden sm:inline text-slate-600">Synced</span>
          </>
        )}
      </button>

      <Dialog
        open={open}
        onOpenChange={setOpen}
        title="Offline Sync Queue"
        description={
          online
            ? 'Connected. Queued stock operations sync automatically in chronological order.'
            : 'Offline. Stock operations on existing items are queued locally and will sync when internet returns.'
        }
        footer={
          <>
            <Button variant="secondary" onClick={() => setOpen(false)}>
              Close
            </Button>
            {online && pendingCount > 0 && (
              <Button loading={syncing} onClick={() => void runSync(false)}>
                <RefreshCw aria-hidden />
                Sync now
              </Button>
            )}
          </>
        }
      >
        <div className="space-y-4">
          {!online && (
            <Alert tone="warning" title="You are offline">
              Cached stock levels are <strong>last synced balances</strong> and may be out of date if other
              devices made changes. Creating new products, changing prices, and managing employees require
              internet.
            </Alert>
          )}

          {!hasIssues || queue.length === 0 ? (
            <p className="py-6 text-center text-sm text-slate-500">
              All stock operations are up to date with the server.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-lg border border-slate-200">
              {queue.map((item) => (
                <li key={item.idempotency_key} className="space-y-2 p-3.5 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="truncate font-semibold text-slate-900">{item.item_label}</p>
                      <p className="text-xs text-slate-500">
                        {item.movement_type.toUpperCase()} · Qty: {item.quantity} ·{' '}
                        {formatDateTime(item.client_created_at)}
                      </p>
                    </div>
                    <Badge
                      tone={
                        item.status === 'conflict' || item.status === 'failed'
                          ? 'danger'
                          : item.status === 'syncing'
                            ? 'info'
                            : 'warning'
                      }
                    >
                      {item.status}
                    </Badge>
                  </div>
                  {item.error_message && (
                    <p className="rounded bg-red-50 px-2.5 py-1.5 text-xs text-red-700">
                      {item.error_message}
                    </p>
                  )}
                  {(item.status === 'conflict' || item.status === 'failed') && (
                    <div className="flex gap-2">
                      {online && (
                        <Button
                          size="sm"
                          variant="secondary"
                          onClick={() => void retryItem(item.idempotency_key)}
                        >
                          <RefreshCw aria-hidden />
                          Retry
                        </Button>
                      )}
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-red-600 hover:bg-red-50"
                        onClick={() => void discardItem(item.idempotency_key)}
                      >
                        <Trash2 aria-hidden />
                        Discard
                      </Button>
                    </div>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </Dialog>
    </>
  );
}
