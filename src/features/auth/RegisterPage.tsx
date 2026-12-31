import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link } from 'react-router-dom';
import { MailCheck } from 'lucide-react';
import { AuthLayout } from './AuthLayout';
import { useAuth } from './AuthProvider';
import { registerSchema, type RegisterInput } from '@/lib/validation';
import { toUserMessage } from '@/lib/errors';
import { Field, Input } from '@/components/ui/Form';
import { PasswordInput } from '@/components/ui/PasswordInput';
import { Button } from '@/components/ui/Button';
import { Alert, EmptyState } from '@/components/ui/Primitives';

export function RegisterPage() {
  const { signUp } = useAuth();
  const [serverError, setServerError] = useState<string | null>(null);
  const [confirmEmailFor, setConfirmEmailFor] = useState<string | null>(null);
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
  } = useForm<RegisterInput>({ resolver: zodResolver(registerSchema) });

  const onSubmit = handleSubmit(async (values) => {
    setServerError(null);
    try {
      const { needsEmailConfirmation } = await signUp(values);
      // If no confirmation is needed, the session is active and the route
      // guards move the user on to shop setup automatically.
      if (needsEmailConfirmation) setConfirmEmailFor(values.email);
    } catch (err) {
      setServerError(toUserMessage(err));
    }
  });

  if (confirmEmailFor) {
    return (
      <AuthLayout title="Check your email">
        <EmptyState
          icon={<MailCheck />}
          title="Confirm your email address"
          description={
            <>
              We sent a confirmation link to <strong>{confirmEmailFor}</strong>. Open it to continue setting up
              your shop.
            </>
          }
          action={
            <Button asChild variant="secondary">
              <Link to="/login">Back to sign in</Link>
            </Button>
          }
        />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      title="Create your shop account"
      subtitle="For shop owners. You will add your shop details and employees next."
    >
      <form onSubmit={onSubmit} className="space-y-5" noValidate>
        {serverError && <Alert tone="danger">{serverError}</Alert>}
        <Field label="Your full name" error={errors.fullName?.message} required>
          {(p) => <Input {...p} autoComplete="name" {...register('fullName')} />}
        </Field>
        <Field label="Email" error={errors.email?.message} required>
          {(p) => <Input {...p} type="email" autoComplete="email" inputMode="email" {...register('email')} />}
        </Field>
        <Field label="Password" error={errors.password?.message} hint="At least 8 characters" required>
          {(p) => <PasswordInput {...p} autoComplete="new-password" {...register('password')} />}
        </Field>
        <Field label="Confirm password" error={errors.confirmPassword?.message} required>
          {(p) => <PasswordInput {...p} autoComplete="new-password" {...register('confirmPassword')} />}
        </Field>
        <Button type="submit" size="lg" block loading={isSubmitting}>
          Create account
        </Button>
      </form>
      <p className="mt-8 text-center text-sm text-slate-600">
        Already have an account?{' '}
        <Link to="/login" className="font-semibold text-brand-700 hover:underline">
          Sign in
        </Link>
      </p>
    </AuthLayout>
  );
}
