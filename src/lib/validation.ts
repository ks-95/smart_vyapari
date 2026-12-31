import { z } from 'zod';

/**
 * Client-side validation schemas. They mirror the database CHECK constraints
 * and RPC validations so users get instant feedback; the server re-validates.
 */
export const PHONE_RE = /^\+?[0-9][0-9 -]{6,18}$/;
export const PINCODE_RE = /^[1-9][0-9]{5}$/;
export const GSTIN_RE = /^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

const optionalText = (max: number, label: string) =>
  z
    .string()
    .trim()
    .max(max, `${label} must be at most ${max} characters`)
    .optional()
    .or(z.literal(''));

const optionalPattern = (re: RegExp, message: string) =>
  z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || re.test(v), message);

export const emailSchema = z.string().trim().toLowerCase().email('Enter a valid email address');
export const passwordSchema = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(72, 'Password must be at most 72 characters');

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1, 'Enter your password'),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const registerSchema = z
  .object({
    fullName: z.string().trim().min(1, 'Enter your name').max(120),
    email: emailSchema,
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });
export type RegisterInput = z.infer<typeof registerSchema>;

export const shopProfileSchema = z.object({
  name: z.string().trim().min(2, 'Shop name must be at least 2 characters').max(120),
  phone: optionalPattern(PHONE_RE, 'Enter a valid phone number'),
  email: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || z.string().email().safeParse(v).success, 'Enter a valid email address'),
  address_line: optionalText(300, 'Address'),
  city: optionalText(80, 'City'),
  state: optionalText(80, 'State'),
  pincode: optionalPattern(PINCODE_RE, 'Enter a valid 6-digit PIN code'),
  gstin: z
    .string()
    .trim()
    .toUpperCase()
    .optional()
    .refine((v) => !v || GSTIN_RE.test(v), 'Enter a valid 15-character GSTIN'),
});
export type ShopProfileInput = z.infer<typeof shopProfileSchema>;

export const shopSetupSchema = shopProfileSchema.extend({
  ownerName: z.string().trim().min(1, 'Enter your name').max(120),
});
export type ShopSetupInput = z.infer<typeof shopSetupSchema>;

export const shopSettingsSchema = shopProfileSchema.extend({
  low_stock_threshold: z.coerce
    .number({ invalid_type_error: 'Enter a number' })
    .int('Use a whole number')
    .min(0, 'Cannot be negative')
    .max(100000),
});
export type ShopSettingsInput = z.infer<typeof shopSettingsSchema>;

export const myProfileSchema = z.object({
  full_name: z.string().trim().min(1, 'Enter your name').max(120),
  phone: optionalPattern(PHONE_RE, 'Enter a valid phone number'),
});
export type MyProfileInput = z.infer<typeof myProfileSchema>;

export const changePasswordSchema = z
  .object({
    password: passwordSchema,
    confirmPassword: z.string(),
  })
  .refine((v) => v.password === v.confirmPassword, {
    message: 'Passwords do not match',
    path: ['confirmPassword'],
  });
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;

export const addEmployeeSchema = z.object({
  full_name: z.string().trim().min(1, 'Enter the employee name').max(120),
  email: emailSchema,
  phone: optionalPattern(PHONE_RE, 'Enter a valid phone number'),
  role: z.enum(['manager', 'staff'], { errorMap: () => ({ message: 'Choose a role' }) }),
  password: passwordSchema,
});
export type AddEmployeeInput = z.infer<typeof addEmployeeSchema>;

export const resetPasswordSchema = z.object({ password: passwordSchema });
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;

/** Converts '' / undefined to null for optional DB columns. */
export function emptyToNull(v: string | undefined | null): string | null {
  const t = v?.trim();
  return t ? t : null;
}

export const INDIAN_STATES = [
  'Andaman and Nicobar Islands',
  'Andhra Pradesh',
  'Arunachal Pradesh',
  'Assam',
  'Bihar',
  'Chandigarh',
  'Chhattisgarh',
  'Dadra and Nagar Haveli and Daman and Diu',
  'Delhi',
  'Goa',
  'Gujarat',
  'Haryana',
  'Himachal Pradesh',
  'Jammu and Kashmir',
  'Jharkhand',
  'Karnataka',
  'Kerala',
  'Ladakh',
  'Lakshadweep',
  'Madhya Pradesh',
  'Maharashtra',
  'Manipur',
  'Meghalaya',
  'Mizoram',
  'Nagaland',
  'Odisha',
  'Puducherry',
  'Punjab',
  'Rajasthan',
  'Sikkim',
  'Tamil Nadu',
  'Telangana',
  'Tripura',
  'Uttar Pradesh',
  'Uttarakhand',
  'West Bengal',
] as const;
