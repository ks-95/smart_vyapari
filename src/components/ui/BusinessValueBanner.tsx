import { ArrowUpRight, BarChart3, Boxes, Sparkles, TrendingUp } from 'lucide-react';
import { cn } from '@/lib/utils';

interface BusinessValueBannerProps {
  /** 'dashboard' = compact horizontal hero card; 'auth' = dark brand showcase panel. */
  variant?: 'dashboard' | 'auth';
  className?: string;
}

const ANIMATED_BARS = [
  { h: '42%', delay: '0s', tone: 'bg-brand-300/80' },
  { h: '64%', delay: '0.35s', tone: 'bg-brand-300/90' },
  { h: '52%', delay: '0.7s', tone: 'bg-emerald-300/85' },
  { h: '80%', delay: '1.05s', tone: 'bg-emerald-300' },
  { h: '68%', delay: '1.4s', tone: 'bg-brand-200' },
  { h: '94%', delay: '1.75s', tone: 'bg-white' },
];

/**
 * Lightweight pure-CSS animated showcase highlighting Smart-Vyapari's core value:
 *   - "Sale, stock, business insights and stock performance at one place"
 *   - "Update and Upgrade your business"
 * Respects prefers-reduced-motion automatically via CSS.
 */
export function BusinessValueBanner({ variant = 'dashboard', className }: BusinessValueBannerProps) {
  const isAuth = variant === 'auth';

  return (
    <section
      aria-label="Smart-Vyapari highlights"
      className={cn(
        'sv-gradient-pan relative overflow-hidden rounded-2xl border',
        isAuth
          ? 'border-white/15 bg-gradient-to-br from-brand-800/90 via-brand-900 to-slate-900 p-5 text-white'
          : 'border-brand-200/70 bg-gradient-to-br from-brand-900 via-brand-800 to-teal-900 p-5 text-white shadow-[var(--shadow-elevated)] sm:p-6',
        className,
      )}
    >
      {/* Subtle decorative radial glow */}
      <div
        className="pointer-events-none absolute -right-16 -top-16 size-56 rounded-full bg-brand-400/20 blur-3xl"
        aria-hidden
      />
      <div
        className="pointer-events-none absolute -bottom-20 -left-12 size-48 rounded-full bg-emerald-400/15 blur-3xl"
        aria-hidden
      />

      <div className="relative flex flex-col gap-5 md:flex-row md:items-center md:justify-between">
        {/* Copy */}
        <div className="max-w-xl space-y-2.5">
          <div className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/10 px-3 py-1 text-xs font-semibold text-brand-100 backdrop-blur-xs">
            <span className="relative flex size-2">
              <span className="sv-dot-ping absolute inline-flex size-full rounded-full bg-emerald-300" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
            </span>
            <Sparkles className="size-3.5 text-brand-200" aria-hidden />
            <span>Update and Upgrade your business</span>
          </div>

          <h2 className="text-lg font-bold leading-snug tracking-tight text-white sm:text-xl">
            Sale, stock, business insights and stock performance at one place
          </h2>

          <div className="flex flex-wrap gap-2 pt-0.5 text-xs text-brand-100/90">
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1">
              <TrendingUp className="size-3.5 text-emerald-300" aria-hidden />
              Live sales tracking
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1">
              <Boxes className="size-3.5 text-brand-200" aria-hidden />
              Real-time stock ledger
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/10 px-2.5 py-1">
              <BarChart3 className="size-3.5 text-amber-300" aria-hidden />
              Performance insights
            </span>
          </div>
        </div>

        {/* Lightweight animated graphic widget */}
        <div
          className="relative flex shrink-0 items-end justify-between gap-3 rounded-xl border border-white/15 bg-white/10 p-3.5 backdrop-blur-sm sm:min-w-[230px]"
          aria-hidden
        >
          <div className="sv-float space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-brand-200">
              Stock Performance
            </p>
            <div className="flex items-center gap-1 text-sm font-bold text-white">
              <span>All-in-One</span>
              <ArrowUpRight className="size-4 text-emerald-300" />
            </div>
            <p className="text-[11px] text-brand-100/80">Synced across devices</p>
          </div>

          <div className="sv-float-delayed flex h-14 items-end gap-1.5 pl-2">
            {ANIMATED_BARS.map((bar, idx) => (
              <span
                key={idx}
                className={cn('sv-bar-pulse w-2 rounded-t-sm', bar.tone)}
                style={{ height: bar.h, animationDelay: bar.delay }}
              />
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
