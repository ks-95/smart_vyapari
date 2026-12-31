import { getSupabase } from '@/lib/supabase';

export type FeaturePriority = 'low' | 'medium' | 'high';

export interface FeatureRequestRow {
  id: string;
  shop_id: string;
  submitted_by_name: string | null;
  title: string;
  description: string;
  priority: FeaturePriority;
  contact: string | null;
  status: string;
  created_at: string;
  /** True when saved locally because the user was offline or the table is not pushed yet. */
  local_only?: boolean;
}

const LOCAL_STORAGE_KEY = 'smart_vyapari_feature_requests_v1';

function readLocalRequests(): FeatureRequestRow[] {
  try {
    const raw = localStorage.getItem(LOCAL_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as FeatureRequestRow[]) : [];
  } catch {
    return [];
  }
}

function saveLocalRequest(row: FeatureRequestRow): void {
  try {
    const current = readLocalRequests();
    localStorage.setItem(LOCAL_STORAGE_KEY, JSON.stringify([row, ...current].slice(0, 30)));
  } catch {
    /* ignore quota errors */
  }
}

export async function listFeatureRequests(shopId: string | undefined): Promise<FeatureRequestRow[]> {
  const local = readLocalRequests().filter((r) => !shopId || r.shop_id === shopId);
  try {
    const { data, error } = await getSupabase()
      .from('feature_requests')
      .select('id, shop_id, submitted_by_name, title, description, priority, contact, status, created_at')
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) return local;
    const remote = (data as FeatureRequestRow[]) ?? [];
    const remoteIds = new Set(remote.map((r) => r.id));
    return [...remote, ...local.filter((l) => !remoteIds.has(l.id))];
  } catch {
    return local;
  }
}

export async function submitFeatureRequest(params: {
  shopId: string;
  actorName: string;
  title: string;
  description: string;
  priority: FeaturePriority;
  contact?: string;
}): Promise<{ row: FeatureRequestRow; savedRemotely: boolean }> {
  const title = params.title.trim();
  const description = params.description.trim();
  const contact = params.contact?.trim() || null;

  try {
    const { data, error } = await getSupabase().rpc('submit_feature_request', {
      p_title: title,
      p_description: description,
      p_priority: params.priority,
      p_contact: contact,
    });
    if (!error && data) {
      return { row: data as FeatureRequestRow, savedRemotely: true };
    }
  } catch {
    /* fall through to local persistence */
  }

  // Graceful fallback so users never lose feedback while offline or before pushing migration 0012.
  const localRow: FeatureRequestRow = {
    id: crypto.randomUUID(),
    shop_id: params.shopId,
    submitted_by_name: params.actorName,
    title,
    description,
    priority: params.priority,
    contact,
    status: 'submitted',
    created_at: new Date().toISOString(),
    local_only: true,
  };
  saveLocalRequest(localRow);
  return { row: localRow, savedRemotely: false };
}
