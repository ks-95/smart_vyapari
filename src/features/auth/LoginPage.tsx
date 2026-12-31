import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthLayout } from './AuthLayout';
import { useAuth } from './AuthProvider';
import { loginSchema, type LoginInput } from '@/lib/validation';
import { toUserMessage } from '@/lib/errors';
import { Field, Input } from '@/components/ui/Form';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Button } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Primitives';

export function LoginPage() {
  const { signIn } = useAuth();
  const navigate = useNavigate();
  const location = useLocation();
  const [serverError, setServerError] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<LoginInput>({ resolver: zodResolver(loginSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      await signIn(values.email, values.password);
      const from = (location.state as { from?: string } | null)?.from;
      navigate(from && from !== '/login' ? from : '/', { replace: true });
    } catch (err) {
      setServerError(toUserMessage(err));
    }
  });

  return (
    <AuthLayout
      title="Sign in"
      subtitle="Owners and employees sign in here with their own email and password."
    >
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {serverError && <Alert tone="danger">{serverError}</Alert>}
        <Field label="Email" error={errors.email?.message}>
          {(p) => <Input {...p} type="email" autoComplete="email" inputMode="email" {...register('email')} />}
        </Field>
        <Field label="Password" error={errors.password?.message}>
          {(p) => <PasswordInput {...p} autoComplete="current-password" {...register('password')} />}
        </Field>
        <Button type="submit" size="lg" block loading={isSubmitting}>
          Sign in
        </Button>
      </form>
      <p className="mt-8 text-center text-sm text-slate-600">
        New shop owner?{' '}
        <Link to="/register" className="font-semibold text-brand-700 hover:underline">
          Create your shop account
        </Link>
      </p>
      <p className="mt-2 text-center text-xs text-slate-500">
        Employees: your login is created by your shop owner.
      </p>
    </AuthLayout>
  );
}
