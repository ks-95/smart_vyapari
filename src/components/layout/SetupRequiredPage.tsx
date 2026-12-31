import { Database, ExternalLink } from 'lucide-react';
import { Logo } from '@/features/auth/AuthLayout';
import { BRAND } from '@/config/brand';
import { Card, CardBody } from '@/components/ui/Primitives';

/** Shown when VITE_SUPABASE_URL / VITE_SUPABASE_ANON_KEY are not configured yet. */
export function SetupRequiredPage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center bg-slate-50 px-4 py-12">
      <div className="w-full max-w-xl">
        <div className="mb-6 flex justify-center">
          <Logo />
        </div>
        <Card>
          <CardBody className="space-y-5 p-6 sm:p-8">
            <div className="flex items-start gap-3">
              <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-amber-50 text-amber-700">
                <Database className="size-5" aria-hidden />
              </div>
              <div>
                <h1 className="text-xl font-bold text-slate-900">Connect Supabase to get started</h1>
                <p className="mt-1 text-sm text-slate-600">
                  {BRAND.name} needs your Supabase project URL and public anon key before sign-in and database
                  features can work.
                </p>
              </div>
            </div>

            <ol className="list-decimal space-y-2.5 pl-5 text-sm text-slate-700">
              <li>
                Create a free project at{' '}
                <a
                  href="https://supabase.com/dashboard"
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-medium text-brand-700 hover:underline"
                >
                  supabase.com/dashboard
                  <ExternalLink className="size-3.5" aria-hidden />
                </a>
                .
              </li>
              <li>
                Copy <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">.env.example</code> to{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">.env.local</code>.
              </li>
              <li>
                Paste your <strong>Project URL</strong> into{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">VITE_SUPABASE_URL</code> and your{' '}
                <strong>anon public key</strong> into{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">VITE_SUPABASE_ANON_KEY</code>.
                Never put the <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">service_role</code>{' '}
                key in this file.
              </li>
              <li>
                Apply the SQL migrations in{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">supabase/migrations/</code> and
                deploy the{' '}
                <code className="rounded bg-slate-100 px-1.5 py-0.5 text-xs">manage-employee</code> Edge
                Function.
              </li>
              <li>Restart the dev server.</li>
            </ol>

            <div className="rounded-lg bg-slate-900 p-4 font-mono text-xs text-slate-100">
              <div>VITE_SUPABASE_URL=https://your-project-ref.supabase.co</div>
              <div>VITE_SUPABASE_ANON_KEY=your-public-anon-key</div>
            </div>
          </CardBody>
        </Card>
      </div>
    </div>
  );
}
