/**
 * Converts Supabase / PostgREST / Edge Function errors into short messages a
 * shop owner can understand. Server-side validation is the source of truth;
 * this only improves wording.
 */
const CONSTRAINT_MESSAGES: Record<string, string> = {
  shops_name_len: 'Shop name must be between 2 and 120 characters.',
  shops_phone_format: 'Enter a valid phone number.',
  shops_email_format: 'Enter a valid email address.',
  shops_pincode_format: 'Enter a valid 6-digit PIN code.',
  shops_gstin_format: 'Enter a valid 15-character GSTIN, or leave it empty.',
  shops_low_stock_range: 'Low-stock alert level must be between 0 and 100000.',
  profiles_full_name_len: 'Name must be between 1 and 120 characters.',
  profiles_phone_format: 'Enter a valid phone number.',
  shop_members_one_shop_per_user: 'This account already belongs to a shop.',
  categories_name_len: 'Category name must be between 1 and 60 characters.',
  categories_shop_name_key: 'A category with this name already exists.',
  manufacturers_name_len: 'Manufacturer name must be between 1 and 120 characters.',
  manufacturers_phone_format: 'Enter a valid phone number.',
  manufacturers_notes_len: 'Notes must be at most 500 characters.',
  manufacturers_shop_name_key: 'A manufacturer with this name already exists.',
  size_options_name_len: 'Size must be between 1 and 40 characters.',
  size_options_shop_name_key: 'This size is already in your list.',
  products_name_len: 'Product name must be between 1 and 120 characters.',
  product_variants_prices_non_negative: 'Prices cannot be negative.',
  product_variants_selling_le_mrp: 'Selling price cannot be more than MRP.',
  product_lines_selling_le_mrp: 'Selling price cannot be more than MRP.',
  barcodes_value_key: 'A duplicate barcode occurred. Please try again.',
};

const AUTH_MESSAGES: Array<[RegExp, string]> = [
  [/invalid login credentials/i, 'Incorrect email or password.'],
  [/email not confirmed/i, 'Please confirm your email address first. Check your inbox.'],
  [/user is banned|banned/i, 'This account has been deactivated. Contact your shop owner.'],
  [/user already registered/i, 'An account with this email already exists. Try signing in.'],
  [/password should be at least/i, 'Password is too short.'],
  [/rate limit|too many requests/i, 'Too many attempts. Please wait a minute and try again.'],
  [/failed to fetch|networkerror|network request failed/i, 'No internet connection. Please check your network.'],
];

export function toUserMessage(error: unknown, fallback = 'Something went wrong. Please try again.'): string {
  if (!error) return fallback;
  const message =
    typeof error === 'string'
      ? error
      : error instanceof Error
        ? error.message
        : typeof error === 'object' && error !== null && 'message' in error
          ? String((error as { message: unknown }).message)
          : '';

  for (const [constraint, friendly] of Object.entries(CONSTRAINT_MESSAGES)) {
    if (message.includes(constraint)) return friendly;
  }
  for (const [re, friendly] of AUTH_MESSAGES) {
    if (re.test(message)) return friendly;
  }
  if (/permission denied|row-level security/i.test(message)) {
    return 'You do not have permission to do this.';
  }
  return message || fallback;
}

/** Extracts the `{ error }` body returned by our Edge Functions. */
export async function edgeFunctionError(error: unknown): Promise<string> {
  const ctx = (error as { context?: unknown })?.context;
  if (ctx instanceof Response) {
    try {
      const body = (await ctx.clone().json()) as { error?: string };
      if (body?.error) return toUserMessage(body.error);
    } catch {
      /* fall through */
    }
  }
  return toUserMessage(error);
}
