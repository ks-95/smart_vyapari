# RetailFlow

Cloud-based, multi-tenant retail inventory management SaaS built initially for Indian clothing and garment retailers.

- **Frontend:** React 19, TypeScript (strict), Tailwind CSS v4, React Router v7, TanStack Query v5, React Hook Form + Zod
- **Backend:** Supabase (PostgreSQL, Row Level Security, Auth, Edge Functions)
- **Testing:** Vitest (unit/component) + local PostgreSQL migration & RLS security test runner

> **Current status:** All 5 phases complete! Multi-tenant SaaS with RLS, generic retail stock entry (`Product → Manufacturer(s) → Size → Price → Barcode`), Code 128 A4 sticker printing, ZXing camera + USB/Bluetooth barcode scanning, Inventory ledger, live Dashboard + Recharts, Reports + CSV export + Audit Logs, Offline IndexedDB sync queue, and PWA support.

---

## Quick Start

### 1. Install dependencies
```bash
npm install
```

### 2. Configure environment variables
Copy `.env.example` to `.env.local` and fill in your Supabase credentials:
```bash
cp .env.example .env.local
```
```env
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_ANON_KEY=your-public-anon-key
```
> **Security:** Only put the **public anon key** in `.env.local`. Never expose `service_role` in any `VITE_*` variable.

If `.env.local` is not configured yet, the app displays a guided setup screen instead of crashing.

### 3. Start the dev server
```bash
npm run dev
```

---

## Supabase Setup (when ready to share / deploy)

### Option A: Hosted Supabase project
1. Create a project at [supabase.com/dashboard](https://supabase.com/dashboard).
2. Install the Supabase CLI (`npx supabase`) and link your project:
   ```bash
   npx supabase login
   npx supabase link --project-ref <your-project-ref>
   ```
3. Push database migrations:
   ```bash
   npx supabase db push --linked
   ```
4. Deploy the employee management Edge Function (runs with the server-side service-role key injected automatically by Supabase):
   ```bash
   npx supabase functions deploy manage-employee
   ```
5. In **Authentication → URL Configuration**, add your local/deployed URLs to **Redirect URLs** (e.g. `http://localhost:5173/**`).

### Migrations
Migrations live in `supabase/migrations/` in chronological order:
1. `20261220000100_foundation.sql` — `private` schema, `member_role` enum, `set_updated_at()` and `prevent_modification()` triggers
2. `20261220000200_core_tenancy.sql` — `shops`, `profiles`, `shop_members`, auto-profile triggers
3. `20261220000300_audit.sql` — append-only `audit_logs` and `private.write_audit()`
4. `20261220000400_rls.sql` — RLS helper functions, tightened privileges, tenant isolation policies
5. `20261220000500_tenancy_rpcs.sql` — `create_shop`, `log_login`, `set_member_role`, `set_member_active`, service-role helpers
6. `20261221000100_catalog.sql` — generic retail catalog (`categories`, `manufacturers`, `size_options`, `products`, `product_lines`, `product_variants`, `barcodes`, uniform-pricing sync triggers, SKU & Code 128 barcode sequences, RLS)
7. `20261221000200_stock_ledger.sql` — `stock_balances`, append-only `stock_movements`, `record_stock_movement()` RPC (blocks negative stock, idempotent)
8. `20261221000300_stock_entry.sql` — atomic `create_stock_entry()` and `get_product_entry_context()` RPCs
9. `20261224000100_barcode_lookup.sql` — tenant-isolated `lookup_variant_by_barcode()` and `list_barcode_catalog()` RPCs
10. `20261227000100_inventory_dashboard_reports.sql` — `list_inventory()`, `get_variant_movements()`, `get_dashboard_summary()`, `get_stock_movements_report()`, `get_audit_logs_report()`

For production hosting, see [docs/DEPLOYMENT.md](docs/DEPLOYMENT.md).

---

## Running Tests & Checks

```bash
npm run typecheck   # TypeScript strict check
npm run lint        # ESLint
npm test            # Vitest unit tests
npm run test:db     # Spins up a throw-away local Postgres cluster, applies all migrations, runs RLS tests
npm run build       # Production build
```

`npm run test:db` requires PostgreSQL 15+ installed locally (auto-detected on Windows), or set `TEST_DATABASE_URL` to run against a disposable remote database (never production).

---

## Roles & Permissions (Phase 1)

| Capability | Owner | Manager | Staff |
|---|:-:|:-:|:-:|
| Shop settings & employees | Yes | No | No |
| Categories / item types / sizes | Yes | Yes | No |
| Manufacturers (create during entry) | Yes | Yes | Yes |
| Create products / variants & print labels | Yes | Yes | Yes |
| Edit prices & manual stock adjustments | Yes | Yes | No |
| Stock IN / OUT / return / damaged | Yes | Yes | Yes |
| Reports & audit history | Yes | Yes (read) | No |

All permissions are enforced both in the backend (PostgreSQL RLS + SECURITY DEFINER RPCs) and in the UI.
