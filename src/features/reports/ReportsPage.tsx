import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Download, FileSpreadsheet, ShieldCheck } from 'lucide-react';
import {
  getAuditLogsReport,
  getStockMovementsReport,
  inventoryKeys,
  listInventory,
} from '@/features/inventory/api';
import type { MovementType } from '@/features/barcode/api';
import { formatDateTime, formatINR } from '@/lib/format';
import { toUserMessage } from '@/lib/errors';
import { cn } from '@/lib/utils';
import { brandFileName } from '@/config/brand';
import { Alert, Badge, Card, CardBody, PageHeader, Skeleton } from '@/components/ui/Primitives';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Form';

type Tab = 'movements' | 'valuation' | 'audit';

function downloadCsv(filename: string, headers: string[], rows: Array<Array<string | number | null>>) {
  const escape = (v: string | number | null) => {
    const s = v === null || v === undefined ? '' : String(v);
    return `"${s.replace(/"/g, '""')}"`;
  };
  const csv = [headers.map(escape).join(','), ...rows.map((r) => r.map(escape).join(','))].join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ReportsPage() {
  const [tab, setTab] = useState<Tab>('movements');

  return (
    <div className="space-y-6">
      <PageHeader
        title="Reports & Audit Logs"
        description="Stock valuation, movement ledger exports, and immutable employee activity history."
      />

      <div className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 shadow-sm" role="tablist">
        {(
          [
            { id: 'movements', label: 'Stock Movements' },
            { id: 'valuation', label: 'Stock Valuation' },
            { id: 'audit', label: 'Audit Logs' },
          ] as const
        ).map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              'inline-flex h-10 items-center gap-2 rounded-lg px-4 text-sm font-semibold transition-colors',
              tab === t.id ? 'bg-brand-700 text-white' : 'text-slate-600 hover:bg-slate-100',
            )}
          >
            {t.label}
          </button>
        ))}
      </div>

      {tab === 'movements' && <MovementsReportTab />}
      {tab === 'valuation' && <ValuationReportTab />}
      {tab === 'audit' && <AuditLogsTab />}
    </div>
  );
}

function MovementsReportTab() {
  const [days, setDays] = useState(30);
  const [type, setType] = useState<MovementType | 'opening' | ''>('');

  const query = useQuery({
    queryKey: inventoryKeys.movementReport(days, type),
    queryFn: () => getStockMovementsReport(days, type),
  });
  const rows = query.data ?? [];

  const handleExport = () => {
    downloadCsv(
      brandFileName(`movements-${days}d`, 'csv'),
      ['Date', 'Product', 'Manufacturer', 'Size', 'SKU', 'Type', 'Delta', 'Prev', 'New', 'User', 'Reference', 'Notes'],
      rows.map((r) => [
        r.created_at,
        r.product_name,
        r.manufacturer_name,
        r.size,
        r.sku,
        r.movement_type,
        r.quantity_delta,
        r.previous_balance,
        r.new_balance,
        r.performed_by_name,
        r.reference,
        r.notes,
      ]),
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-2">
          <Select className="h-10 w-36 text-sm" value={String(days)} onChange={(e) => setDays(Number(e.target.value))}>
            <option value="7">Last 7 days</option>
            <option value="30">Last 30 days</option>
            <option value="90">Last 90 days</option>
          </Select>
          <Select
            className="h-10 w-44 text-sm"
            value={type}
            onChange={(e) => setType(e.target.value as MovementType | 'opening' | '')}
          >
            <option value="">All movement types</option>
            <option value="opening">Opening stock</option>
            <option value="purchase">Purchase / IN</option>
            <option value="sale">Sale / OUT</option>
            <option value="return">Return</option>
            <option value="damaged">Damaged</option>
            <option value="adjustment">Adjustment</option>
          </Select>
        </div>
        <Button variant="secondary" disabled={rows.length === 0} onClick={handleExport}>
          <Download aria-hidden />
          Export CSV
        </Button>
      </div>

      {query.isError && <Alert tone="danger">{toUserMessage(query.error)}</Alert>}

      <Card>
        {query.isPending ? (
          <div className="p-5">
            <Skeleton className="h-40 w-full" />
          </div>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">No movements in this period.</p>
        ) : (
          <>
            {/* Mobile card layout */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {rows.map((r) => (
                <li key={r.id} className="space-y-1.5 p-4 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{r.product_name}</p>
                      <p className="text-xs text-slate-500">
                        {r.manufacturer_name}
                        {r.size ? ` · ${r.size}` : ''}
                      </p>
                    </div>
                    <Badge tone={r.quantity_delta > 0 ? 'success' : 'warning'} className="tabular-nums shrink-0">
                      {r.quantity_delta > 0 ? `+${r.quantity_delta}` : r.quantity_delta}
                    </Badge>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500">
                    <span className="capitalize">
                      {r.movement_type} · Bal {r.previous_balance} → <strong className="text-slate-700">{r.new_balance}</strong>
                    </span>
                    <span>{r.performed_by_name}</span>
                  </div>
                  <p className="text-[11px] text-slate-400">
                    {formatDateTime(r.created_at)}
                    {r.reference ? ` · Ref: ${r.reference}` : ''}
                  </p>
                </li>
              ))}
            </ul>

            {/* Tablet & desktop table layout */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Time</th>
                    <th className="px-4 py-3">Item</th>
                    <th className="px-4 py-3">Type</th>
                    <th className="px-4 py-3">Change</th>
                    <th className="px-4 py-3">Balance</th>
                    <th className="px-4 py-3">By</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {rows.map((r) => (
                    <tr key={r.id} className="hover:bg-slate-50/70">
                      <td className="whitespace-nowrap px-4 py-3 text-xs text-slate-500">
                        {formatDateTime(r.created_at)}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{r.product_name}</p>
                        <p className="text-xs text-slate-500">
                          {r.manufacturer_name}
                          {r.size ? ` · ${r.size}` : ''}
                          {r.reference ? ` · Ref: ${r.reference}` : ''}
                        </p>
                      </td>
                      <td className="px-4 py-3 capitalize">{r.movement_type}</td>
                      <td className="tabular-nums px-4 py-3 font-semibold">
                        <span className={r.quantity_delta > 0 ? 'text-emerald-700' : 'text-amber-700'}>
                          {r.quantity_delta > 0 ? `+${r.quantity_delta}` : r.quantity_delta}
                        </span>
                      </td>
                      <td className="tabular-nums px-4 py-3 text-slate-600">
                        {r.previous_balance} → <strong>{r.new_balance}</strong>
                      </td>
                      <td className="px-4 py-3 text-slate-600">{r.performed_by_name}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function ValuationReportTab() {
  const query = useQuery({
    queryKey: inventoryKeys.list({ report: 'valuation' }),
    queryFn: () => listInventory({}),
  });
  const items = query.data ?? [];

  const totals = items.reduce(
    (acc, item) => {
      acc.units += item.quantity;
      acc.cost += item.quantity * (item.purchase_price ?? 0);
      acc.sell += item.quantity * item.selling_price;
      return acc;
    },
    { units: 0, cost: 0, sell: 0 },
  );

  const handleExport = () => {
    downloadCsv(
      brandFileName('valuation', 'csv'),
      ['Product', 'Manufacturer', 'Size', 'SKU', 'Barcode', 'Qty', 'Cost Price', 'Selling Price', 'Total Cost', 'Total Selling'],
      items.map((i) => [
        i.product_name,
        i.manufacturer_name,
        i.size,
        i.sku,
        i.barcode,
        i.quantity,
        i.purchase_price,
        i.selling_price,
        i.quantity * (i.purchase_price ?? 0),
        i.quantity * i.selling_price,
      ]),
    );
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap gap-3 text-sm">
          <Badge tone="neutral">Units: {totals.units}</Badge>
          <Badge tone="brand">Cost value: {formatINR(totals.cost)}</Badge>
          <Badge tone="success">Selling value: {formatINR(totals.sell)}</Badge>
        </div>
        <Button variant="secondary" disabled={items.length === 0} onClick={handleExport}>
          <FileSpreadsheet aria-hidden />
          Export CSV
        </Button>
      </div>

      <Card>
        {query.isPending ? (
          <CardBody>
            <Skeleton className="h-40 w-full" />
          </CardBody>
        ) : (
          <>
            {/* Mobile card layout */}
            <ul className="divide-y divide-slate-100 md:hidden">
              {items.map((i) => (
                <li key={i.variant_id} className="space-y-1.5 p-4 text-sm">
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <p className="font-semibold text-slate-900">{i.product_name}</p>
                      <p className="text-xs text-slate-500">
                        {i.manufacturer_name}
                        {i.size ? ` · ${i.size}` : ''}
                      </p>
                    </div>
                    <Badge tone="neutral" className="tabular-nums shrink-0">
                      Qty: {i.quantity}
                    </Badge>
                  </div>
                  <div className="tabular-nums flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600">
                    <span>
                      Cost {formatINR(i.purchase_price)} · Sell {formatINR(i.selling_price)}
                    </span>
                    <span className="font-bold text-slate-900">
                      Value {formatINR(i.quantity * (i.purchase_price ?? 0))}
                    </span>
                  </div>
                </li>
              ))}
            </ul>

            {/* Tablet & desktop table layout */}
            <div className="hidden overflow-x-auto md:block">
              <table className="w-full text-left text-sm">
                <thead className="border-b border-slate-200 bg-slate-50 text-xs uppercase text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Item</th>
                    <th className="px-4 py-3">Qty</th>
                    <th className="px-4 py-3">Cost</th>
                    <th className="px-4 py-3">Selling</th>
                    <th className="px-4 py-3">Stock Cost Value</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {items.map((i) => (
                    <tr key={i.variant_id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-3">
                        <p className="font-medium text-slate-900">{i.product_name}</p>
                        <p className="text-xs text-slate-500">
                          {i.manufacturer_name}
                          {i.size ? ` · ${i.size}` : ''}
                        </p>
                      </td>
                      <td className="tabular-nums px-4 py-3 font-semibold">{i.quantity}</td>
                      <td className="tabular-nums px-4 py-3">{formatINR(i.purchase_price)}</td>
                      <td className="tabular-nums px-4 py-3">{formatINR(i.selling_price)}</td>
                      <td className="tabular-nums px-4 py-3 font-semibold">
                        {formatINR(i.quantity * (i.purchase_price ?? 0))}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}
      </Card>
    </div>
  );
}

function AuditLogsTab() {
  const [prefix, setPrefix] = useState('');
  const query = useQuery({
    queryKey: inventoryKeys.auditLogs(prefix),
    queryFn: () => getAuditLogsReport(prefix),
  });
  const rows = query.data ?? [];

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Select className="h-10 w-52 text-sm" value={prefix} onChange={(e) => setPrefix(e.target.value)}>
          <option value="">All activity</option>
          <option value="stock.">Stock movements</option>
          <option value="variant.">New variants</option>
          <option value="barcode.">Barcodes</option>
          <option value="price.">Price updates</option>
          <option value="employee.">Employees</option>
          <option value="auth.">Logins</option>
        </Select>
        <Badge tone="neutral">
          <ShieldCheck className="size-3.5" aria-hidden />
          Append-only (cannot be edited or deleted)
        </Badge>
      </div>

      {query.isError && <Alert tone="danger">{toUserMessage(query.error)}</Alert>}

      <Card>
        {query.isPending ? (
          <CardBody>
            <Skeleton className="h-40 w-full" />
          </CardBody>
        ) : rows.length === 0 ? (
          <p className="py-10 text-center text-sm text-slate-500">No audit records found.</p>
        ) : (
          <ul className="divide-y divide-slate-100">
            {rows.map((log) => (
              <li key={log.id} className="flex flex-col gap-1 p-4 text-sm sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Badge tone="brand">{log.action}</Badge>
                    <span className="font-semibold text-slate-900">{log.actor_name}</span>
                  </div>
                  {Object.keys(log.details).length > 0 && (
                    <p className="mt-1 truncate font-mono text-xs text-slate-500">
                      {JSON.stringify(log.details)}
                    </p>
                  )}
                </div>
                <span className="shrink-0 text-xs text-slate-400">{formatDateTime(log.created_at)}</span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
