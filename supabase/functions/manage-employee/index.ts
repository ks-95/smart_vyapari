// =============================================================================
// manage-employee — Supabase Edge Function (Deno)
//
// Owner-only operations that require Supabase Auth admin privileges:
//   * create          – create an employee login and add them to the shop
//   * set_active      – activate / deactivate an employee (+ ban/unban login)
//   * reset_password  – owner sets a new password for an employee
//
// Security:
//   * The service-role key is read from the function's environment (injected by
//     Supabase) and never leaves the server.
//   * The caller is identified from their JWT; authorisation (active owner of
//     the shop) is checked here AND again inside the SQL functions.
// =============================================================================
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
const PHONE_RE = /^\+?[0-9][0-9 \-]{6,18}$/;
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const BAN_FOREVER = '876000h'; // ~100 years

class HttpError extends Error {
  constructor(
    public status: number,
    message: string,
  ) {
    super(message);
  }
}

function json(status: number, body: unknown) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function requireString(v: unknown, field: string, min: number, max: number): string {
  if (typeof v !== 'string') throw new HttpError(400, `${field} is required`);
  const s = v.trim();
  if (s.length < min || s.length > max) {
    throw new HttpError(400, `${field} must be between ${min} and ${max} characters`);
  }
  return s;
}

function validatePassword(v: unknown): string {
  if (typeof v !== 'string' || v.length < 8 || v.length > 72) {
    throw new HttpError(400, 'Password must be between 8 and 72 characters');
  }
  return v;
}

function validateMemberId(v: unknown): string {
  if (typeof v !== 'string' || !UUID_RE.test(v)) throw new HttpError(400, 'Invalid employee id');
  return v;
}

interface CallerContext {
  userId: string;
  shopId: string;
  userClient: SupabaseClient;
  admin: SupabaseClient;
}

async function getCaller(req: Request): Promise<CallerContext> {
  const url = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anonKey || !serviceKey) throw new HttpError(500, 'Function is not configured');

  const authHeader = req.headers.get('Authorization');
  if (!authHeader?.startsWith('Bearer ')) throw new HttpError(401, 'Not signed in');

  const userClient = createClient(url, anonKey, {
    global: { headers: { Authorization: authHeader } },
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const admin = createClient(url, serviceKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  const { data: userData, error: userErr } = await userClient.auth.getUser();
  if (userErr || !userData.user) throw new HttpError(401, 'Session expired. Please sign in again.');

  // RLS lets a user read their own membership row.
  const { data: membership, error: memErr } = await userClient
    .from('shop_members')
    .select('shop_id, role, is_active')
    .eq('user_id', userData.user.id)
    .maybeSingle();
  if (memErr) throw new HttpError(500, 'Could not verify your account');
  if (!membership || membership.role !== 'owner' || !membership.is_active) {
    throw new HttpError(403, 'Only the shop owner can manage employees');
  }

  return { userId: userData.user.id, shopId: membership.shop_id, userClient, admin };
}

async function createEmployee(ctx: CallerContext, body: Record<string, unknown>) {
  const fullName = requireString(body.full_name, 'Name', 1, 120);
  const email = requireString(body.email, 'Email', 3, 254).toLowerCase();
  if (!EMAIL_RE.test(email)) throw new HttpError(400, 'Enter a valid email address');
  const password = validatePassword(body.password);
  const role = body.role;
  if (role !== 'manager' && role !== 'staff') throw new HttpError(400, 'Role must be manager or staff');
  let phone: string | null = null;
  if (typeof body.phone === 'string' && body.phone.trim() !== '') {
    phone = body.phone.trim();
    if (!PHONE_RE.test(phone)) throw new HttpError(400, 'Enter a valid phone number');
  }

  const { data: created, error: createErr } = await ctx.admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true, // owner vouches for the employee; no confirmation email
    user_metadata: { full_name: fullName },
  });
  if (createErr || !created.user) {
    const msg = createErr?.message ?? '';
    if (/already|registered|exists/i.test(msg)) {
      throw new HttpError(409, 'An account with this email already exists');
    }
    throw new HttpError(400, msg || 'Could not create the employee login');
  }

  const { data: member, error: rpcErr } = await ctx.admin.rpc('admin_add_shop_member', {
    p_shop_id: ctx.shopId,
    p_user_id: created.user.id,
    p_role: role,
    p_actor_id: ctx.userId,
    p_phone: phone,
  });
  if (rpcErr) {
    // Roll back the auth user so we never leave an orphan login behind.
    await ctx.admin.auth.admin.deleteUser(created.user.id);
    throw new HttpError(400, rpcErr.message);
  }
  return { member };
}

async function setActive(ctx: CallerContext, body: Record<string, unknown>) {
  const memberId = validateMemberId(body.member_id);
  if (typeof body.active !== 'boolean') throw new HttpError(400, 'active must be true or false');

  // Runs with the caller's JWT: SQL re-checks ownership and writes the audit log.
  const { data: member, error } = await ctx.userClient.rpc('set_member_active', {
    p_member_id: memberId,
    p_active: body.active,
  });
  if (error) throw new HttpError(error.code === '42501' ? 403 : 400, error.message);

  const { error: banErr } = await ctx.admin.auth.admin.updateUserById(member.user_id, {
    ban_duration: body.active ? 'none' : BAN_FOREVER,
  });
  // Data access is already revoked by RLS; report a ban failure as a warning.
  return { member, warning: banErr ? 'Status saved, but the login could not be blocked/unblocked.' : null };
}

async function resetPassword(ctx: CallerContext, body: Record<string, unknown>) {
  const memberId = validateMemberId(body.member_id);
  const password = validatePassword(body.password);

  const { data: target, error } = await ctx.admin
    .from('shop_members')
    .select('user_id, shop_id, role')
    .eq('id', memberId)
    .maybeSingle();
  if (error) throw new HttpError(500, 'Could not load employee');
  if (!target || target.shop_id !== ctx.shopId) throw new HttpError(404, 'Employee not found');
  if (target.role === 'owner') throw new HttpError(403, 'Use the account settings to change your own password');

  const { error: updErr } = await ctx.admin.auth.admin.updateUserById(target.user_id, { password });
  if (updErr) throw new HttpError(400, updErr.message);

  await ctx.admin.rpc('admin_write_audit', {
    p_shop_id: ctx.shopId,
    p_actor_id: ctx.userId,
    p_action: 'employee.password_reset',
    p_entity_type: 'user',
    p_entity_id: target.user_id,
    p_details: {},
  });
  return { ok: true };
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json(405, { error: 'Method not allowed' });

  try {
    const body = (await req.json().catch(() => null)) as Record<string, unknown> | null;
    if (!body || typeof body.action !== 'string') throw new HttpError(400, 'Missing action');

    const ctx = await getCaller(req);
    switch (body.action) {
      case 'create':
        return json(200, await createEmployee(ctx, body));
      case 'set_active':
        return json(200, await setActive(ctx, body));
      case 'reset_password':
        return json(200, await resetPassword(ctx, body));
      default:
        throw new HttpError(400, 'Unknown action');
    }
  } catch (err) {
    if (err instanceof HttpError) return json(err.status, { error: err.message });
    console.error(err);
    return json(500, { error: 'Unexpected server error' });
  }
});
