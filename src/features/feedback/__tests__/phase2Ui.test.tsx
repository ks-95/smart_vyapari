import { describe, expect, it, vi, beforeEach } from 'vitest';
import { render, screen } from '@testing-library/react';
import { BusinessValueBanner } from '@/components/ui/BusinessValueBanner';
import { submitFeatureRequest, listFeatureRequests } from '@/features/feedback/api';

const rpcMock = vi.fn();

vi.mock('@/lib/supabase', () => ({
  getSupabase: () => ({
    rpc: rpcMock,
    from: () => ({
      select: () => ({
        order: () => ({
          limit: async () => ({ data: null, error: new Error('offline') }),
        }),
      }),
    }),
  }),
}));

describe('BusinessValueBanner', () => {
  it('displays both required business value highlight messages', () => {
    render(<BusinessValueBanner variant="dashboard" />);
    expect(
      screen.getByText(/Sale, stock, business insights and stock performance at one place/i),
    ).toBeInTheDocument();
    expect(screen.getByText(/Update and Upgrade your business/i)).toBeInTheDocument();
  });
});

describe('feature requests persistence', () => {
  beforeEach(() => {
    localStorage.clear();
    rpcMock.mockReset();
  });

  it('persists to Supabase RPC when online', async () => {
    rpcMock.mockResolvedValueOnce({
      data: {
        id: 'req-1',
        shop_id: 'shop-1',
        submitted_by_name: 'Asha',
        title: 'GST Invoice PDF',
        description: 'Download GST-ready PDF invoices.',
        priority: 'high',
        contact: '9876543210',
        status: 'submitted',
        created_at: new Date().toISOString(),
      },
      error: null,
    });

    const res = await submitFeatureRequest({
      shopId: 'shop-1',
      actorName: 'Asha',
      title: 'GST Invoice PDF',
      description: 'Download GST-ready PDF invoices.',
      priority: 'high',
      contact: '9876543210',
    });

    expect(res.savedRemotely).toBe(true);
    expect(res.row.title).toBe('GST Invoice PDF');
  });

  it('falls back to local persistence when offline so feedback is never lost', async () => {
    rpcMock.mockRejectedValueOnce(new Error('Failed to fetch'));

    const res = await submitFeatureRequest({
      shopId: 'shop-1',
      actorName: 'Asha',
      title: 'WhatsApp Share',
      description: 'Share bill summary over WhatsApp.',
      priority: 'medium',
    });

    expect(res.savedRemotely).toBe(false);
    expect(res.row.local_only).toBe(true);

    const list = await listFeatureRequests('shop-1');
    expect(list.some((r) => r.title === 'WhatsApp Share')).toBe(true);
  });
});
