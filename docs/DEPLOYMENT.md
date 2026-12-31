# Smart-Vyapari Deployment Guide

## 1. Prerequisites
- A hosted Supabase project ([supabase.com/dashboard](https://supabase.com/dashboard))
- Node.js 20+
- A static/SPA host (Vercel, Netlify, Cloudflare Pages, or Nginx)

---

## 2. Database & Edge Function Setup
Link your local workspace to your Supabase project and push all 10 migrations:

```powershell
npx supabase login
npx supabase link --project-ref <your-project-ref>
npx supabase db push --linked
npx supabase functions deploy manage-employee --project-ref <your-project-ref>
```

### Auth URL Configuration
In **Supabase Dashboard → Authentication → URL Configuration**:
- Set **Site URL** to your production domain (e.g. `https://app.smartvyapari.in`)
- Add `https://app.smartvyapari.in/**` to **Redirect URLs**
- Enable **Confirm email** under **Authentication → Providers → Email** for production.

---

## 3. Frontend Environment Variables
Configure these two **public** variables in your hosting provider (Vercel / Netlify / Cloudflare Pages):

```env
VITE_SUPABASE_URL=https://<your-project-ref>.supabase.co
VITE_SUPABASE_ANON_KEY=<your-public-anon-key>
```

> **Security:** Never expose `SUPABASE_SERVICE_ROLE_KEY` in any `VITE_*` variable or frontend bundle.

---

## 4. Build & Deploy
```powershell
npm ci
npm run typecheck
npm run lint
npm test
npm run build
```

Deploy the generated `dist/` folder. Because Smart-Vyapari uses client-side routing (`react-router-dom`), configure your host to rewrite all routes to `/index.html`:
- **Vercel (`vercel.json`):** `{ "rewrites": [{ "source": "/(.*)", "destination": "/index.html" }] }`
- **Netlify (`public/_redirects`):** `/* /index.html 200`

---

## 5. Security Checklist
- [x] `VITE_*` contains only `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`
- [x] PostgreSQL RLS enabled on every tenant table (`shops`, `profiles`, `shop_members`, `categories`, `manufacturers`, `size_options`, `products`, `product_lines`, `product_variants`, `barcodes`, `stock_balances`, `stock_movements`, `audit_logs`)
- [x] All stock-changing operations execute inside `SECURITY DEFINER` RPCs with row locks (`SELECT ... FOR UPDATE`) and idempotency keys
- [x] Negative stock blocked at both RPC and `CHECK (quantity >= 0)` constraint levels
- [x] `stock_movements` and `audit_logs` are append-only (`UPDATE`/`DELETE`/`TRUNCATE` blocked by trigger)
- [x] Cost (`purchase_price`) columns hidden from `staff` via column-level `GRANT`s and role checks in RPCs
- [x] Employee creation/deactivation/password-reset run in the `manage-employee` Edge Function after verifying active `owner` JWT
