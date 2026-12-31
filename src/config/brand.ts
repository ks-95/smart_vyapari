/**
 * Single source of truth for product branding.
 *
 * Every user-visible product name, page title, PWA manifest field and export
 * file name must come from here so a future rebrand is a one-file change.
 * (index.html is static, so a unit test asserts it stays in sync.)
 */
export const BRAND = {
  name: 'Smart-Vyapari',
  shortName: 'Smart-Vyapari',
  /** Rendered as two-tone wordmark: "Smart" + "-Vyapari". */
  wordmark: { primary: 'Smart', accent: '-Vyapari' },
  tagline: 'Inventory, billing & returns for every retail business',
  description:
    'Smart-Vyapari – multi-tenant retail management for every kind of shop: inventory, barcode labels, billing, returns and dues relaxation.',
  /** Lower-case, URL/file-safe identifier. */
  slug: 'smart-vyapari',
  themeColor: '#0f766e',
  backgroundColor: '#f8fafc',
  /**
   * Storage keys created before the rebrand. They are intentionally NOT renamed:
   * renaming the IndexedDB database would silently drop stock movements that are
   * queued offline and not yet synced.
   */
  legacyStorageKeys: { offlineDb: 'retailflow_offline_v1' },
} as const;

/** Browser tab title, e.g. "Inventory · Smart-Vyapari". */
export function pageTitle(section?: string | null): string {
  const s = section?.trim();
  return s ? `${s} · ${BRAND.name}` : `${BRAND.name} — ${BRAND.tagline}`;
}

/** Branded export file name, e.g. "smart-vyapari-valuation.csv". */
export function brandFileName(base: string, ext: string): string {
  const safeBase = base
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  const safeExt = ext.replace(/^\.+/, '').toLowerCase();
  return `${BRAND.slug}-${safeBase || 'export'}.${safeExt}`;
}
