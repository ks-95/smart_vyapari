import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  Barcode,
  Boxes,
  IndianRupee,
  PackagePlus,
  TrendingUp,
} from 'lucide-react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getDashboardSummary, inventoryKeys } from '@/features/inventory/api';
import { useAuth } from '@/features/auth/AuthProvider';
import { usePermissions } from '@/features/auth/usePermissions';
import { ROLE_LABELS } from '@/lib/permissions';
import { formatDateTime, formatINR, formatINRCompact, formatNumber } from '@/lib/format';
import { toUserMessage } from '@/lib/errors';
import { Alert, Badge, Card, CardBody, CardHeader, PageHeader, Skeleton } from '@/components/ui/Primitives';
import { BusinessValueBanner } from '@/components/ui/BusinessValueBanner';
import { Button } from '@/components/ui/Button';
import { Select } from '@/components/ui/Form';

export function DashboardPage() {
  const { shop, profile, role } = useAuth();
  const { can } = usePermissions();
  const [days, setDays] = useState(30);

  const query = useQuery({
    queryKey: inventoryKeys.dashboard(days),
    queryFn: () => getDashboardSummary(days),
  });

  const data = query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={`Welcome, ${profile?.full_name?.split(' ')[0] ?? 'there'}`}
        description={
          shop ? (
            <span className="inline-flex flex-wrap items-center gap-2">
              <span>{shop.name}</span>
              <Badge tone="brand">Code: {shop.shop_code}</Badge>
              {role && <Badge tone="neutral">{ROLE_LABELS[role]}</Badge>}
            </span>
          ) : undefined
        }
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Dashboard date range"
              className="h-10 w-36 text-sm"
              value={String(days)}
              onChange={(e) => setDays(Number(e.target.value))}
            >
              <option value="7">Last 7 days</option>
              <option value="30">Last 30 days</option>
              <option value="90">Last 90 days</option>
            </Select>
            <Button asChild variant="secondary">
              <Link to="/barcode">
                <Barcode aria-hidden />
                Scan
              </Link>
            </Button>
            <Button asChild>
              <Link to="/add-stock">
                <PackagePlus aria-hidden />
                Add stock
              </Link>
            </Button>
          </div>
        }
      />

      {query.isError && <Alert tone="danger">{toUserMessage(query.error)}</Alert>}

      <BusinessValueBanner variant="dashboard" />

      {/* KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <KpiCard
          label="Product variants"
          value={data ? formatNumber(data.total_variants) : null}
          sub={data ? `${formatNumber(data.total_units)} total units in stock` : undefined}
          icon={<Boxes className="size-5 text-brand-700" />}
        />

        {can('valuation.view') ? (
          <>
            <KpiCard
              label="Inventory cost value"
              value={data ? formatINRCompact(data.total_cost_value) : null}
              sub="At purchase price"
              icon={<IndianRupee className="size-5 text-brand-700" />}
            />
            <KpiCard
              label="Stock selling value"
              value={data ? formatINRCompact(data.total_selling_value) : null}
              sub="At selling price"
              icon={<TrendingUp className="size-5 text-emerald-700" />}
            />
            <KpiCard
              label={`Sales (${days}d)`}
              value={data ? formatINRCompact(data.sales_revenue) : null}
              sub={data ? `${formatNumber(data.sales_units)} units sold · ${formatNumber(data.purchase_units)} IN` : undefined}
              icon={<TrendingUp className="size-5 text-sky-700" />}
            />
          </>
        ) : (
          <>
            <KpiCard
              label="Total stock units"
              value={data ? formatNumber(data.total_units) : null}
              sub="Across all variants"
              icon={<Boxes className="size-5 text-brand-700" />}
            />
            <KpiCard
              label={`Units sold (${days}d)`}
              value={data ? formatNumber(data.sales_units) : null}
              sub={data ? `${formatNumber(data.purchase_units)} units added` : undefined}
              icon={<TrendingUp className="size-5 text-sky-700" />}
            />
            <KpiCard
              label="Low-stock alerts"
              value={data ? formatNumber(data.low_stock_count) : null}
              sub={data ? `At or below ${data.low_stock_threshold} units` : undefined}
              icon={<AlertTriangle className="size-5 text-amber-600" />}
            />
          </>
        )}
      </div>

      {/* Chart + Low Stock */}
      <div className="grid gap-6 lg:grid-cols-[1.4fr_1fr]">
        <Card>
          <CardHeader
            title="Stock movement activity"
            description={`Daily units IN vs OUT over the last ${days} days`}
          />
          <CardBody>
            {query.isPending ? (
              <Skeleton className="h-64 w-full" />
            ) : !data || data.daily_movements.length === 0 ? (
              <div className="flex h-64 items-center justify-center text-sm text-slate-500">
                No stock movements recorded in the last {days} days.
              </div>
            ) : (
              <div className="h-64 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={data.daily_movements}>
                    <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
                    <XAxis dataKey="date" tick={{ fontSize: 12, fill: '#64748b' }} />
                    <YAxis tick={{ fontSize: 12, fill: '#64748b' }} allowDecimals={false} />
                    <Tooltip />
                    <Bar dataKey="stock_in" name="Stock IN" fill="#0f766e" radius={[4, 4, 0, 0]} />
                    <Bar dataKey="stock_out" name="Stock OUT" fill="#f59e0b" radius={[4, 4, 0, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader
            title="Low-stock items"
            description={data ? `Items with ≤ ${data.low_stock_threshold} units` : undefined}
            action={
              <Button asChild variant="ghost" size="sm">
                <Link to="/inventory">View all</Link>
              </Button>
            }
          />
          <CardBody>
            {query.isPending ? (
              <Skeleton className="h-48 w-full" />
            ) : !data || data.low_stock_items.length === 0 ? (
              <p className="py-10 text-center text-sm text-slate-500">All items are well stocked.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.low_stock_items.map((item) => (
                  <li key={item.variant_id} className="flex items-center justify-between gap-2 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{item.product_name}</p>
                      <p className="truncate text-xs text-slate-500">
                        {item.manufacturer_name}
                        {item.size ? ` · ${item.size}` : ''}
                      </p>
                    </div>
                    <Badge tone={item.quantity === 0 ? 'danger' : 'warning'}>{item.quantity} left</Badge>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>

      {/* Recently added + Recent movements */}
      <div className="grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader title="Recently added variants" />
          <CardBody>
            {query.isPending ? (
              <Skeleton className="h-40 w-full" />
            ) : !data || data.recently_added.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">No products added yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.recently_added.map((item) => (
                  <li key={item.variant_id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">{item.product_name}</p>
                      <p className="truncate text-xs text-slate-500">
                        {item.manufacturer_name}
                        {item.size ? ` · ${item.size}` : ''}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <p className="font-semibold text-slate-900">{formatINR(item.selling_price)}</p>
                      <p className="text-xs text-slate-500">Qty: {item.quantity}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>

        <Card>
          <CardHeader title="Recent stock movements" />
          <CardBody>
            {query.isPending ? (
              <Skeleton className="h-40 w-full" />
            ) : !data || data.recent_movements.length === 0 ? (
              <p className="py-8 text-center text-sm text-slate-500">No stock movements yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {data.recent_movements.map((m) => (
                  <li key={m.id} className="flex items-center justify-between gap-3 py-2.5 text-sm">
                    <div className="min-w-0">
                      <p className="truncate font-medium text-slate-900">
                        {m.product_name}
                        {m.size ? ` (${m.size})` : ''}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {m.performed_by_name} · {formatDateTime(m.created_at)}
                      </p>
                    </div>
                    <div className="shrink-0 text-right">
                      <Badge tone={m.quantity_delta > 0 ? 'success' : 'warning'}>
                        {m.quantity_delta > 0 ? `+${m.quantity_delta}` : m.quantity_delta}
                      </Badge>
                      <p className="mt-0.5 text-xs text-slate-400">Bal: {m.new_balance}</p>
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </CardBody>
        </Card>
      </div>
    </div>
  );
}

function KpiCard({
  label,
  value,
  sub,
  icon,
}: {
  label: string;
  value: string | null;
  sub?: string;
  icon: React.ReactNode;
}) {
  return (
    <Card className="transition-all hover:border-brand-200 hover:shadow-md">
      <CardBody className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</p>
          {value === null ? (
            <Skeleton className="mt-2 h-8 w-24" />
          ) : (
            <p className="tabular-nums mt-1.5 text-2xl font-bold tracking-tight text-slate-900">{value}</p>
          )}
          {sub && <p className="mt-1 truncate text-xs text-slate-500">{sub}</p>}
        </div>
        <div className="flex size-10 shrink-0 items-center justify-center rounded-xl bg-brand-50/80 ring-1 ring-inset ring-brand-100">
          {icon}
        </div>
      </CardBody>
    </Card>
  );
}
