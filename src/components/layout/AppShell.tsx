import { useState, type ComponentType } from 'react';
import { NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import {
  BarChart3,
  Barcode,
  Boxes,
  Factory,
  LayoutDashboard,
  Lightbulb,
  LogOut,
  Menu,
  PackagePlus,
  Settings,
  Tags,
  Users,
  X,
} from 'lucide-react';
import { useAuth } from '@/features/auth/AuthProvider';
import { Logo } from '@/features/auth/AuthLayout';
import { RequestFeatureModal } from '@/features/feedback/RequestFeatureModal';
import { BRAND } from '@/config/brand';
import { can, ROLE_LABELS, type Permission } from '@/lib/permissions';
import { cn, initials } from '@/lib/utils';
import { Badge } from '@/components/ui/Primitives';
import { Button } from '@/components/ui/Button';
import { SyncIndicator } from './SyncIndicator';

interface NavItem {
  to: string;
  label: string;
  shortLabel?: string;
  icon: ComponentType<{ className?: string }>;
  permission?: Permission;
  mobilePrimary?: boolean;
  end?: boolean;
}

const NAV_ITEMS: NavItem[] = [
  { to: '/', label: 'Dashboard', icon: LayoutDashboard, mobilePrimary: true, end: true },
  { to: '/inventory', label: 'Inventory', icon: Boxes, mobilePrimary: true },
  { to: '/add-stock', label: 'Add Stock', shortLabel: 'Add', icon: PackagePlus, mobilePrimary: true },
  { to: '/barcode', label: 'Barcode', icon: Barcode, mobilePrimary: true },
  { to: '/manufacturers', label: 'Manufacturers', icon: Factory },
  { to: '/categories', label: 'Categories', icon: Tags, permission: 'catalog.manage' },
  { to: '/employees', label: 'Employees', icon: Users, permission: 'employees.manage' },
  { to: '/reports', label: 'Reports', icon: BarChart3, permission: 'reports.view' },
  { to: '/settings', label: 'Settings', icon: Settings },
];

export function AppShell() {
  const { shop, profile, role, signOut } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [featureModalOpen, setFeatureModalOpen] = useState(false);

  const visibleItems = NAV_ITEMS.filter((item) => !item.permission || can(role, item.permission));
  const mobileBottomItems = visibleItems.filter((item) => item.mobilePrimary).slice(0, 4);

  const handleSignOut = async () => {
    await signOut();
    navigate('/login', { replace: true });
  };

  const renderLinks = (onNavigate?: () => void) => (
    <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-4" aria-label="Main navigation">
      {visibleItems.map(({ to, label, icon: Icon, end }) => (
        <NavLink
          key={to}
          to={to}
          end={end}
          onClick={onNavigate}
          className={({ isActive }) =>
            cn(
              'flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium transition-all',
              isActive
                ? 'bg-brand-50 font-semibold text-brand-800 ring-1 ring-inset ring-brand-200/70'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
            )
          }
        >
          <Icon className="size-5 shrink-0" aria-hidden />
          <span className="truncate">{label}</span>
        </NavLink>
      ))}
    </nav>
  );

  const currentNav = visibleItems.find((item) =>
    item.end ? location.pathname === item.to : location.pathname.startsWith(item.to),
  );

  return (
    <div className="min-h-dvh bg-slate-50/90 lg:flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:sticky lg:top-0 lg:flex lg:h-dvh lg:w-64 lg:shrink-0 lg:flex-col lg:border-r lg:border-slate-200/90 lg:bg-white">
        <div className="flex h-16 items-center justify-between border-b border-slate-100 px-5">
          <Logo />
          <SyncIndicator />
        </div>
        {shop && (
          <div className="border-b border-slate-100 bg-slate-50/60 px-5 py-3">
            <p className="truncate text-sm font-semibold text-slate-900">{shop.name}</p>
            <p className="text-xs font-medium text-slate-500">Code: {shop.shop_code}</p>
          </div>
        )}
        {renderLinks()}

        {/* Always-visible Request a Feature action */}
        <div className="px-3 pb-2">
          <button
            type="button"
            onClick={() => setFeatureModalOpen(true)}
            className="flex w-full items-center gap-2.5 rounded-xl border border-brand-200/80 bg-brand-50/70 px-3 py-2.5 text-left text-sm font-semibold text-brand-800 transition-colors hover:bg-brand-100/80"
          >
            <Lightbulb className="size-4 shrink-0 text-brand-700" aria-hidden />
            <span className="truncate">Request a Feature</span>
          </button>
        </div>

        <div className="border-t border-slate-100 p-3">
          <div className="mb-2 flex items-center gap-3 rounded-xl px-2 py-1.5">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-full bg-brand-100 text-xs font-bold text-brand-800">
              {initials(profile?.full_name)}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-slate-900">{profile?.full_name ?? 'User'}</p>
              {role && (
                <Badge tone={role === 'owner' ? 'brand' : role === 'manager' ? 'info' : 'neutral'} className="mt-0.5">
                  {ROLE_LABELS[role]}
                </Badge>
              )}
            </div>
          </div>
          <Button variant="ghost" size="sm" block className="justify-start text-slate-600" onClick={handleSignOut}>
            <LogOut aria-hidden />
            Sign out
          </Button>
        </div>
      </aside>

      {/* Mobile / tablet slide-over drawer */}
      {drawerOpen && (
        <div className="fixed inset-0 z-50 lg:hidden" role="dialog" aria-modal="true" aria-label="Menu">
          <div className="fixed inset-0 bg-slate-900/50 backdrop-blur-[1px]" onClick={() => setDrawerOpen(false)} />
          <div className="fixed inset-y-0 left-0 flex w-72 max-w-[85vw] flex-col bg-white shadow-2xl">
            <div className="flex h-16 items-center justify-between border-b border-slate-100 px-4">
              <Logo />
              <Button variant="ghost" size="icon" aria-label="Close menu" onClick={() => setDrawerOpen(false)}>
                <X />
              </Button>
            </div>
            {shop && (
              <div className="border-b border-slate-100 bg-slate-50/70 px-4 py-3">
                <p className="truncate text-sm font-semibold text-slate-900">{shop.name}</p>
                <p className="text-xs text-slate-500">
                  Code: {shop.shop_code}
                  {role ? ` · ${ROLE_LABELS[role]}` : ''}
                </p>
              </div>
            )}
            {renderLinks(() => setDrawerOpen(false))}
            <div className="safe-bottom space-y-2 border-t border-slate-100 p-3">
              <button
                type="button"
                onClick={() => {
                  setDrawerOpen(false);
                  setFeatureModalOpen(true);
                }}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-xl border border-brand-200 bg-brand-50 px-3 text-sm font-semibold text-brand-800 hover:bg-brand-100"
              >
                <Lightbulb className="size-4 shrink-0 text-brand-700" aria-hidden />
                Request a Feature
              </button>
              <Button variant="ghost" block className="justify-start text-slate-700" onClick={handleSignOut}>
                <LogOut aria-hidden />
                Sign out
              </Button>
            </div>
          </div>
        </div>
      )}

      {/* Main content area */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile & tablet sticky topbar */}
        <header className="sticky top-0 z-30 flex h-14 items-center justify-between gap-2 border-b border-slate-200/90 bg-white/95 px-3 backdrop-blur sm:px-4 lg:hidden">
          <div className="flex min-w-0 items-center gap-1.5">
            <Button
              variant="ghost"
              size="icon"
              aria-label="Open menu"
              onClick={() => setDrawerOpen(true)}
              className="-ml-1 shrink-0"
            >
              <Menu />
            </Button>
            <div className="min-w-0">
              <p className="truncate text-sm font-bold text-slate-900">{currentNav?.label ?? BRAND.name}</p>
              {shop && <p className="truncate text-[11px] text-slate-500">{shop.name}</p>}
            </div>
          </div>
          <div className="flex shrink-0 items-center gap-1.5">
            <button
              type="button"
              onClick={() => setFeatureModalOpen(true)}
              className="inline-flex h-8 items-center gap-1 rounded-full border border-brand-200 bg-brand-50 px-2.5 text-xs font-semibold text-brand-800 hover:bg-brand-100"
              aria-label="Request a Feature"
            >
              <Lightbulb className="size-3.5 shrink-0 text-brand-700" aria-hidden />
              <span className="hidden xs:inline sm:inline">Feature</span>
            </button>
            <SyncIndicator />
          </div>
        </header>

        <main className="sv-fade-up mx-auto w-full max-w-6xl flex-1 px-4 py-5 pb-24 sm:px-6 sm:py-6 lg:px-8 lg:pb-10">
          <Outlet />
        </main>

        {/* Mobile / tablet touch-friendly bottom navigation */}
        <nav
          className="safe-bottom fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-slate-200/90 bg-white/95 backdrop-blur lg:hidden"
          aria-label="Quick navigation"
        >
          {mobileBottomItems.map(({ to, label, shortLabel, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                cn(
                  'flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-semibold transition-colors',
                  isActive ? 'text-brand-700' : 'text-slate-500 hover:text-slate-800',
                )
              }
            >
              <Icon className="size-5" aria-hidden />
              <span className="truncate">{shortLabel ?? label}</span>
            </NavLink>
          ))}
          <button
            type="button"
            onClick={() => setDrawerOpen(true)}
            className="flex min-h-14 flex-col items-center justify-center gap-0.5 px-1 py-1.5 text-[11px] font-semibold text-slate-500 hover:text-slate-800"
          >
            <Menu className="size-5" aria-hidden />
            <span>More</span>
          </button>
        </nav>
      </div>

      <RequestFeatureModal open={featureModalOpen} onOpenChange={setFeatureModalOpen} />
    </div>
  );
}
