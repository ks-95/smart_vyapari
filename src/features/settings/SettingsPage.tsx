import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { toast } from 'sonner';
import { useAuth } from '@/features/auth/AuthProvider';
import { usePermissions } from '@/features/auth/usePermissions';
import { ShopContactFields } from '@/features/auth/ShopSetupPage';
import { getSupabase } from '@/lib/supabase';
import {
  changePasswordSchema,
  emptyToNull,
  myProfileSchema,
  shopSettingsSchema,
  type ChangePasswordInput,
  type MyProfileInput,
  type ShopSettingsInput,
} from '@/lib/validation';
import { toUserMessage } from '@/lib/errors';
import { ROLE_LABELS } from '@/lib/permissions';
import { Badge, Card, CardBody, CardHeader, PageHeader } from '@/components/ui/Primitives';
import { Field, Input } from '@/components/ui/Form';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Button } from '@/components/ui/Button';

export function SettingsPage() {
  const { shop, role } = useAuth();
  const { can } = usePermissions();

  return (
    <div className="space-y-6">
      <PageHeader
        title="Settings"
        description={shop ? `${shop.name} · Shop code ${shop.shop_code}` : 'Manage your account.'}
      />

      {can('shop.manage') && shop && <ShopSettingsCard />}
      <MyProfileCard />
      <ChangePasswordCard />

      {role && !can('shop.manage') && (
        <p className="text-xs text-slate-500">
          Signed in as <Badge tone="neutral">{ROLE_LABELS[role]}</Badge>. Shop details can only be edited by
          the owner.
        </p>
      )}
    </div>
  );
}

function ShopSettingsCard() {
  const { shop, refreshAccount } = useAuth();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<ShopSettingsInput>({
    resolver: zodResolver(shopSettingsSchema),
    values: {
      name: shop?.name ?? '',
      phone: shop?.phone ?? '',
      email: shop?.email ?? '',
      address_line: shop?.address_line ?? '',
      city: shop?.city ?? '',
      state: shop?.state ?? '',
      pincode: shop?.pincode ?? '',
      gstin: shop?.gstin ?? '',
      low_stock_threshold: shop?.low_stock_threshold ?? 5,
    },
  });

  const onSubmit = handleSubmit(async (v) => {
    if (!shop) return;
    const { error } = await getSupabase()
      .from('shops')
      .update({
        name: v.name,
        phone: emptyToNull(v.phone),
        email: emptyToNull(v.email)?.toLowerCase() ?? null,
        address_line: emptyToNull(v.address_line),
        city: emptyToNull(v.city),
        state: emptyToNull(v.state),
        pincode: emptyToNull(v.pincode),
        gstin: emptyToNull(v.gstin)?.toUpperCase() ?? null,
        low_stock_threshold: v.low_stock_threshold,
      })
      .eq('id', shop.id);
    if (error) {
      toast.error(toUserMessage(error));
      return;
    }
    toast.success('Shop details saved');
    await refreshAccount();
  });

  return (
    <Card>
      <CardHeader
        title="Shop details"
        description="Shown on printed barcode stickers and reports."
        action={<Badge tone="brand">Code: {shop?.shop_code}</Badge>}
      />
      <CardBody>
        <form onSubmit={onSubmit} className="space-y-5" noValidate>
          <div className="grid gap-5 sm:grid-cols-[1fr_200px]">
            <Field label="Shop name" error={errors.name?.message} required>
              {(p) => <Input {...p} {...register('name')} />}
            </Field>
            <Field
              label="Low-stock alert level"
              error={errors.low_stock_threshold?.message}
              hint="Default units warning"
              required
            >
              {(p) => <Input {...p} type="number" min={0} inputMode="numeric" {...register('low_stock_threshold')} />}
            </Field>
          </div>
          <ShopContactFields register={register} errors={errors} />
          <div className="flex justify-end">
            <Button type="submit" loading={isSubmitting} disabled={!isDirty}>
              Save shop details
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

function MyProfileCard() {
  const { profile, user, refreshAccount } = useAuth();
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting, isDirty },
  } = useForm<MyProfileInput>({
    resolver: zodResolver(myProfileSchema),
    values: {
      full_name: profile?.full_name ?? '',
      phone: profile?.phone ?? '',
    },
  });

  const onSubmit = handleSubmit(async (v) => {
    if (!user) return;
    const { error } = await getSupabase()
      .from('profiles')
      .update({ full_name: v.full_name, phone: emptyToNull(v.phone) })
      .eq('id', user.id);
    if (error) {
      toast.error(toUserMessage(error));
      return;
    }
    toast.success('Profile updated');
    await refreshAccount();
  });

  return (
    <Card>
      <CardHeader title="My profile" description={user?.email} />
      <CardBody>
        <form onSubmit={onSubmit} className="grid gap-5 sm:grid-cols-2" noValidate>
          <Field label="Full name" error={errors.full_name?.message} required>
            {(p) => <Input {...p} {...register('full_name')} />}
          </Field>
          <Field label="Phone" error={errors.phone?.message}>
            {(p) => <Input {...p} type="tel" inputMode="tel" {...register('phone')} />}
          </Field>
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" variant="secondary" loading={isSubmitting} disabled={!isDirty}>
              Update profile
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}

function ChangePasswordCard() {
  const {
    register,
    handleSubmit,
    reset,
    formState: { errors, isSubmitting },
  } = useForm<ChangePasswordInput>({
    resolver: zodResolver(changePasswordSchema),
    defaultValues: { password: '', confirmPassword: '' },
  });

  const onSubmit = handleSubmit(async ({ password }) => {
    const { error } = await getSupabase().auth.updateUser({ password });
    if (error) {
      toast.error(toUserMessage(error));
      return;
    }
    toast.success('Password changed');
    reset();
  });

  return (
    <Card>
      <CardHeader title="Change password" description="Choose a strong password of at least 8 characters." />
      <CardBody>
        <form onSubmit={onSubmit} className="grid gap-5 sm:grid-cols-2" noValidate>
          <Field label="New password" error={errors.password?.message} required>
            {(p) => <PasswordInput {...p} autoComplete="new-password" {...register('password')} />}
          </Field>
          <Field label="Confirm new password" error={errors.confirmPassword?.message} required>
            {(p) => <PasswordInput {...p} autoComplete="new-password" {...register('confirmPassword')} />}
          </Field>
          <div className="flex justify-end sm:col-span-2">
            <Button type="submit" variant="secondary" loading={isSubmitting}>
              Change password
            </Button>
          </div>
        </form>
      </CardBody>
    </Card>
  );
}
