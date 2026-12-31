import { useState } from 'react';
import { useForm, type UseFormRegister, type FieldErrors } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router-dom';
import { AuthLayout } from './AuthLayout';
import { useAuth } from './AuthProvider';
import { getSupabase } from '@/lib/supabase';
import { emptyToNull, INDIAN_STATES, shopSetupSchema, type ShopSetupInput } from '@/lib/validation';
import { toUserMessage } from '@/lib/errors';
import { Field, Input, Select } from '@/components/ui/Form';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Primitives';

/** Shared address/contact fields used by shop setup and shop settings. */
export function ShopContactFields<T extends ShopSetupInput | Omit<ShopSetupInput, 'ownerName'>>({
  register,
  errors,
  disabled,
}: {
  register: UseFormRegister<T>;
  errors: FieldErrors<T>;
  disabled?: boolean;
}) {
  // The generic keeps this reusable; field names are shared by both schemas.
  const reg = register as unknown as UseFormRegister<ShopSetupInput>;
  const err = errors as FieldErrors<ShopSetupInput>;
  return (
    <>
      <div className="grid gap-5 sm:grid-cols-2">
        <Field label="Shop phone" error={err.phone?.message}>
          {(p) => <Input {...p} type="tel" inputMode="tel" autoComplete="tel" disabled={disabled} {...reg('phone')} />}
        </Field>
        <Field label="Shop email" error={err.email?.message}>
          {(p) => <Input {...p} type="email" inputMode="email" disabled={disabled} {...reg('email')} />}
        </Field>
      </div>
      <Field label="Address" error={err.address_line?.message}>
        {(p) => <Input {...p} autoComplete="street-address" disabled={disabled} {...reg('address_line')} />}
      </Field>
      <div className="grid gap-5 sm:grid-cols-3">
        <Field label="City" error={err.city?.message}>
          {(p) => <Input {...p} autoComplete="address-level2" disabled={disabled} {...reg('city')} />}
        </Field>
        <Field label="State" error={err.state?.message}>
          {(p) => (
            <Select {...p} disabled={disabled} {...reg('state')}>
              <option value="">Select state</option>
              {INDIAN_STATES.map((s) => (
                <option key={s} value={s}>
                  {s}
                </option>
              ))}
            </Select>
          )}
        </Field>
        <Field label="PIN code" error={err.pincode?.message}>
          {(p) => (
            <Input {...p} inputMode="numeric" maxLength={6} autoComplete="postal-code" disabled={disabled} {...reg('pincode')} />
          )}
        </Field>
      </div>
      <Field label="GSTIN" error={err.gstin?.message} hint="Optional. 15 characters, e.g. 27ABCDE1234F1Z5">
        {(p) => (
          <Input {...p} maxLength={15} className="uppercase" disabled={disabled} {...reg('gstin')} />
        )}
      </Field>
    </>
  );
}

export function ShopSetupPage() {
  const { profile, refreshAccount, signOut } = useAuth();
  const navigate = useNavigate();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<ShopSetupInput>({
    resolver: zodResolver(shopSetupSchema),
    values: { ownerName: profile?.full_name ?? '', name: '' },
    resetOptions: { keepDirtyValues: true },
  });

  const onSubmit = handleSubmit(async (v) => {
    setServerError(null);
    const { error } = await getSupabase().rpc('create_shop', {
      p_name: v.name,
      p_owner_name: v.ownerName,
      p_phone: emptyToNull(v.phone),
      p_email: emptyToNull(v.email),
      p_address_line: emptyToNull(v.address_line),
      p_city: emptyToNull(v.city),
      p_state: emptyToNull(v.state),
      p_pincode: emptyToNull(v.pincode),
      p_gstin: emptyToNull(v.gstin),
    });
    if (error) {
      setServerError(toUserMessage(error));
      return;
    }
    await refreshAccount();
    navigate('/', { replace: true });
  });

  return (
    <AuthLayout title="Set up your shop" subtitle="These details appear on barcode labels and reports. You can change them later.">
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {serverError && <Alert tone="danger">{serverError}</Alert>}
        <Field label="Shop name" error={errors.name?.message} required>
          {(p) => <Input {...p} placeholder="e.g. Lakshmi Garments" autoComplete="organization" {...register('name')} />}
        </Field>
        <Field label="Owner name" error={errors.ownerName?.message} required>
          {(p) => <Input {...p} autoComplete="name" {...register('ownerName')} />}
        </Field>
        <ShopContactFields register={register} errors={errors} />
        <Button type="submit" size="lg" block loading={isSubmitting}>
          Create shop
        </Button>
        <Button type="button" variant="ghost" block onClick={() => void signOut()}>
          Sign out
        </Button>
      </form>
    </AuthLayout>
  );
}
