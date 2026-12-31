import { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'sonner';
import { Lightbulb, Send } from 'lucide-react';
import {
  listFeatureRequests,
  submitFeatureRequest,
  type FeaturePriority,
} from './api';
import { useAuth } from '@/features/auth/AuthProvider';
import { formatDate } from '@/lib/format';
import { cn } from '@/lib/utils';
import { Alert, Badge } from '@/components/ui/Primitives';
import { Button } from '@/components/ui/Button';
import { Dialog } from '@/components/ui/Dialog';
import { Field, Input } from '@/components/ui/Form';

const PRIORITIES: Array<{ value: FeaturePriority; label: string; tone: 'neutral' | 'warning' | 'danger' }> = [
  { value: 'low', label: 'Low', tone: 'neutral' },
  { value: 'medium', label: 'Medium', tone: 'warning' },
  { value: 'high', label: 'High', tone: 'danger' },
];

export function RequestFeatureModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const { shop, profile } = useAuth();
  const queryClient = useQueryClient();

  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [priority, setPriority] = useState<FeaturePriority>('medium');
  const [contact, setContact] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const historyQuery = useQuery({
    queryKey: ['feature-requests', shop?.id],
    queryFn: () => listFeatureRequests(shop?.id),
    enabled: open && Boolean(shop?.id),
  });

  const handleClose = () => {
    setError(null);
    onOpenChange(false);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const t = title.trim();
    const d = description.trim();
    if (t.length < 3 || t.length > 120) {
      setError('Enter a short title (between 3 and 120 characters).');
      return;
    }
    if (d.length < 5 || d.length > 1500) {
      setError('Describe what would help your business (at least 5 characters).');
      return;
    }

    setSubmitting(true);
    try {
      const { savedRemotely } = await submitFeatureRequest({
        shopId: shop?.id ?? 'local',
        actorName: profile?.full_name ?? 'Shop User',
        title: t,
        description: d,
        priority,
        contact,
      });

      toast.success(
        savedRemotely
          ? 'Feature request submitted — thank you!'
          : 'Feature request saved locally — thank you!',
      );
      setTitle('');
      setDescription('');
      setPriority('medium');
      setContact('');
      void queryClient.invalidateQueries({ queryKey: ['feature-requests', shop?.id] });
      onOpenChange(false);
    } finally {
      setSubmitting(false);
    }
  };

  const recent = historyQuery.data ?? [];

  return (
    <Dialog
      open={open}
      onOpenChange={(o) => (o ? onOpenChange(true) : handleClose())}
      title="Request a Feature"
      description="Tell us what would make your daily shop work faster or easier. We review every request."
      size="md"
      busy={submitting}
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={submitting}>
            Cancel
          </Button>
          <Button type="submit" form="feature-request-form" loading={submitting}>
            <Send aria-hidden />
            Submit request
          </Button>
        </>
      }
    >
      <div className="space-y-6">
        <form id="feature-request-form" onSubmit={handleSubmit} className="space-y-4" noValidate>
          {error && <Alert tone="danger">{error}</Alert>}

          <Field label="Feature title" required hint="Keep it short and clear">
            {(p) => (
              <Input
                {...p}
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="e.g. WhatsApp bill sharing, GST invoice PDF"
                maxLength={120}
              />
            )}
          </Field>

          <Field label="How would this help your business?" required>
            {(p) => (
              <textarea
                {...p}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Describe your workflow or what you'd like to see…"
                maxLength={1500}
                className="block w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-base text-slate-900 shadow-sm placeholder:text-slate-400 transition-colors focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-600/30 sm:text-sm"
              />
            )}
          </Field>

          <div className="space-y-1.5">
            <span className="block text-sm font-medium text-slate-700">Priority</span>
            <div className="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Feature priority">
              {PRIORITIES.map((item) => {
                const active = priority === item.value;
                return (
                  <button
                    key={item.value}
                    type="button"
                    role="radio"
                    aria-checked={active}
                    onClick={() => setPriority(item.value)}
                    className={cn(
                      'flex h-10 items-center justify-center rounded-lg border text-sm font-semibold transition-colors',
                      active
                        ? 'border-brand-600 bg-brand-50 text-brand-800'
                        : 'border-slate-200 bg-white text-slate-600 hover:bg-slate-50',
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>

          <Field label="Phone or email (optional)" hint="In case we want to follow up when it launches">
            {(p) => (
              <Input
                {...p}
                value={contact}
                onChange={(e) => setContact(e.target.value)}
                placeholder={profile?.phone || profile?.email || 'Optional phone or email'}
                maxLength={120}
              />
            )}
          </Field>
        </form>

        {recent.length > 0 && (
          <div className="border-t border-slate-100 pt-4">
            <div className="mb-2.5 flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wide text-slate-500">
              <Lightbulb className="size-3.5 text-brand-700" aria-hidden />
              Recent requests from your shop
            </div>
            <ul className="max-h-40 space-y-2 overflow-y-auto">
              {recent.slice(0, 5).map((req) => (
                <li
                  key={req.id}
                  className="flex items-start justify-between gap-2 rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 text-xs"
                >
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-slate-800">{req.title}</p>
                    <p className="text-slate-500">
                      {formatDate(req.created_at)}
                      {req.local_only ? ' · Saved locally' : ''}
                    </p>
                  </div>
                  <Badge
                    tone={
                      req.priority === 'high' ? 'danger' : req.priority === 'medium' ? 'warning' : 'neutral'
                    }
                    className="shrink-0 capitalize"
                  >
                    {req.priority}
                  </Badge>
                </li>
              ))}
            </ul>
          </div>
        )}
      </div>
    </Dialog>
  );
}
