import Dexie, { type Table } from 'dexie';
import type { MovementType } from '@/features/barcode/api';
import { BRAND } from '@/config/brand';

export interface CachedVariant {
  variant_id: string;
  shop_id: string;
  product_id: string;
  product_name: string;
  category_id: string | null;
  category_name: string | null;
  manufacturer_id: string;
  manufacturer_name: string;
  size: string | null;
  sku: string;
  barcode: string | null;
  selling_price: number;
  mrp: number | null;
  uniform_pricing: boolean;
  is_active: boolean;
  quantity: number;
  updated_at: string;
}

export type PendingStatus = 'pending' | 'syncing' | 'conflict' | 'failed';

export interface PendingMovement {
  idempotency_key: string;
  shop_id: string;
  variant_id: string;
  item_label: string;
  movement_type: MovementType;
  quantity: number;
  notes: string | null;
  reference: string | null;
  client_created_at: string;
  status: PendingStatus;
  error_message: string | null;
}

class SmartVyapariOfflineDB extends Dexie {
  cachedVariants!: Table<CachedVariant, string>;
  pendingMovements!: Table<PendingMovement, string>;

  constructor() {
    // Legacy database name kept on purpose: renaming would orphan unsynced offline movements.
    super(BRAND.legacyStorageKeys.offlineDb);
    this.version(1).stores({
      cachedVariants: 'variant_id, shop_id, barcode, product_name, manufacturer_name',
      pendingMovements: 'idempotency_key, shop_id, status, client_created_at',
    });
  }
}

export const offlineDb = new SmartVyapariOfflineDB();
