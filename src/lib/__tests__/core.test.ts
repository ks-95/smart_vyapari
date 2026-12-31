import { describe, expect, it } from 'vitest';
import { addEmployeeSchema, shopSetupSchema, registerSchema } from '@/lib/validation';
import { can } from '@/lib/permissions';
import { formatINR, formatINRCompact } from '@/lib/format';
import { readEnv } from '@/lib/env';
import { toUserMessage } from '@/lib/errors';

describe('validation schemas', () => {
  it('validates shop setup with optional GSTIN and PIN code', () => {
    const valid = shopSetupSchema.safeParse({
      name: 'Lakshmi Garments',
      ownerName: 'Lakshmi',
      phone: '+91 9876543210',
      email: 'shop@example.com',
      pincode: '411001',
      gstin: '27abcde1234f1z5',
    });
    expect(valid.success).toBe(true);
    if (valid.success) expect(valid.data.gstin).toBe('27ABCDE1234F1Z5');

    const badPin = shopSetupSchema.safeParse({ name: 'Abc', ownerName: 'A', pincode: '012345' });
    expect(badPin.success).toBe(false);

    const badGstin = shopSetupSchema.safeParse({ name: 'Abc', ownerName: 'A', gstin: 'INVALID' });
    expect(badGstin.success).toBe(false);
  });

  it('rejects mismatched registration passwords', () => {
    const res = registerSchema.safeParse({
      fullName: 'Owner',
      email: 'owner@example.com',
      password: 'password123',
      confirmPassword: 'password456',
    });
    expect(res.success).toBe(false);
  });

  it('forbids creating an employee with owner role', () => {
    const res = addEmployeeSchema.safeParse({
      full_name: 'Ravi',
      email: 'ravi@shop.in',
      role: 'owner',
      password: 'password123',
    });
    expect(res.success).toBe(false);
  });
});

describe('permissions matrix', () => {
  it('grants full access to owner', () => {
    expect(can('owner', 'employees.manage')).toBe(true);
    expect(can('owner', 'shop.manage')).toBe(true);
    expect(can('owner', 'audit.view')).toBe(true);
  });

  it('blocks manager from managing employees and shop settings', () => {
    expect(can('manager', 'employees.manage')).toBe(false);
    expect(can('manager', 'shop.manage')).toBe(false);
    expect(can('manager', 'reports.view')).toBe(true);
    expect(can('manager', 'audit.view')).toBe(true);
  });

  it('limits staff to operational tasks', () => {
    expect(can('staff', 'stock.move')).toBe(true);
    expect(can('staff', 'products.create')).toBe(true);
    expect(can('staff', 'prices.edit')).toBe(false);
    expect(can('staff', 'stock.adjust')).toBe(false);
    expect(can('staff', 'audit.view')).toBe(false);
  });

  it('denies everything when role is null', () => {
    expect(can(null, 'stock.move')).toBe(false);
  });
});

describe('INR formatting', () => {
  it('formats Indian digit grouping', () => {
    expect(formatINR(123456.5)).toContain('1,23,456.50');
    expect(formatINRCompact(123456)).toContain('1,23,456');
    expect(formatINR(null)).toBe('—');
  });
});

describe('env & errors', () => {
  it('treats placeholder env values as unconfigured', () => {
    expect(readEnv({ VITE_SUPABASE_URL: 'https://your-project-ref.supabase.co', VITE_SUPABASE_ANON_KEY: 'abc' })).toBeNull();
    expect(readEnv({ VITE_SUPABASE_URL: 'https://abc.supabase.co', VITE_SUPABASE_ANON_KEY: 'real-key' })).toEqual({
      supabaseUrl: 'https://abc.supabase.co',
      supabaseAnonKey: 'real-key',
    });
  });

  it('maps database constraints to friendly text', () => {
    expect(toUserMessage(new Error('violates check constraint "shops_gstin_format"'))).toContain('GSTIN');
    expect(toUserMessage('Invalid login credentials')).toBe('Incorrect email or password.');
  });
});
