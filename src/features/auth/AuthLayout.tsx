import type { ReactNode } from 'react';
import { Barcode, ShieldCheck, Smartphone, Boxes, Undo2 } from 'lucide-react';
import { BRAND } from '@/config/brand';
import { BusinessValueBanner } from '@/components/ui/BusinessValueBanner';

export function Logo({ light }: { light?: boolean }) {
  return (
    <div className="flex items-center gap-2.5" aria-label={BRAND.name}>
      <div className="flex size-9 items-center justify-center rounded-lg bg-brand-700 text-white shadow-sm ring-1 ring-white/10">
        <Barcode className="size-5" aria-hidden />
      </div>
      <span className={`text-lg font-bold tracking-tight ${light ? 'text-white' : 'text-slate-900'}`} aria-hidden>
        {BRAND.wordmark.primary}
        <span className={light ? 'text-brand-300' : 'text-brand-700'}>{BRAND.wordmark.accent}</span>
      </span>
    </div>
  );
}

const highlights = [
  { icon: Boxes, text: 'Variant-wise stock for any product — size, pack or model' },
  { icon: Barcode, text: 'Barcode labels on a normal printer' },
  { icon: Undo2, text: 'Bills, returns & dues relaxation that always balance' },
  { icon: Smartphone, text: 'Works on mobile and desktop, even offline' },
  { icon: ShieldCheck, text: 'Your business data stays private' },
];

export function AuthLayout({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children: ReactNode }) {
  return (
    <div className="grid min-h-dvh lg:grid-cols-[1fr_1.1fr]">
      <aside className="relative hidden overflow-hidden bg-brand-900 p-10 text-white lg:flex lg:flex-col lg:justify-between">
        <div
          className="pointer-events-none absolute inset-0 opacity-[0.07]"
          style={{
            backgroundImage:
              'repeating-linear-gradient(90deg, #fff 0 2px, transparent 2px 7px, #fff 7px 8px, transparent 8px 14px)',
          }}
          aria-hidden
        />
        <Logo light />
        <div className="relative space-y-6">
          <div>
            <h2 className="text-3xl font-bold leading-tight tracking-tight">
              Run your shop smarter,
              <br />
              whatever you sell.
            </h2>
          </div>
          <BusinessValueBanner variant="auth" />
          <ul className="space-y-3.5">
            {highlights.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sm text-brand-50">
                <span className="flex size-8 shrink-0 items-center justify-center rounded-lg bg-white/10">
                  <Icon className="size-4" aria-hidden />
                </span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative text-sm text-brand-200">© {new Date().getFullYear()} {BRAND.name}</p>
      </aside>

      <main className="flex flex-col justify-center px-4 py-8 sm:px-10">
        <div className="mx-auto w-full max-w-md">
          <div className="mb-6 space-y-4 lg:hidden">
            <Logo />
            <BusinessValueBanner variant="dashboard" />
          </div>
          <h1 className="text-2xl font-bold tracking-tight text-slate-900">{title}</h1>
          {subtitle && <p className="mt-1.5 text-sm text-slate-500">{subtitle}</p>}
          <div className="mt-8">{children}</div>
        </div>
      </main>
    </div>
  );
}
