'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { motion } from 'motion/react';
import { ArrowRight, Lock, Mail, User } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { Button, Field, Input } from '@/components/ui';
import { fadeUp, stagger } from '@/lib/motion';
import { useStudio } from '@/stores/studio';
import { useState } from 'react';

const signIn = z.object({ email: z.email('Enter a valid email'), password: z.string().min(1, 'Enter your password') });
const signUp = z.object({
  firstName: z.string().trim().min(1, 'Enter your first name').max(60),
  lastName: z.string().trim().max(60),
  email: z.email('Enter a valid email'),
  password: z.string().min(8, 'Use at least 8 characters'),
});
type Values = z.infer<typeof signUp>;

export function AuthForm({ mode }: { mode: 'sign-in' | 'sign-up' }) {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(null);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<Values>({
    resolver: zodResolver((mode === 'sign-in' ? signIn : signUp) as unknown as typeof signUp),
    defaultValues: { firstName: '', lastName: '', email: '', password: '' },
  });

  const onSubmit = async (v: Values) => {
    setError(null);
    try {
      await api.post(mode === 'sign-in' ? '/api/auth/login' : '/api/auth/register', v);
      useStudio.getState().clear(); // never carry a previous user's draft over
      const next = params.get('next');
      router.replace(next && next.startsWith('/') && !next.startsWith('//') ? next : '/dashboard');
      router.refresh();
    } catch (err) {
      setError(errorMessage(err));
    }
  };

  return (
    <motion.div variants={stagger(0.06)} initial="hidden" animate="show">
      <motion.p variants={fadeUp} className="eyebrow">{mode === 'sign-in' ? 'Welcome back' : 'Create your account'}</motion.p>
      <motion.h1 variants={fadeUp} className="mt-2 font-display text-[44px] leading-[1.02]">{mode === 'sign-in' ? 'Sign in to your wardrobe' : 'Start your digital wardrobe'}</motion.h1>
      <motion.form variants={fadeUp} onSubmit={handleSubmit(onSubmit)} className="mt-8 space-y-4" noValidate>
        {mode === 'sign-up' && (
          <div className="grid grid-cols-2 gap-3">
            <Field label="First name" error={errors.firstName?.message}>{(id) => <Input id={id} autoComplete="given-name" leading={<User className="h-4 w-4" />} {...register('firstName')} />}</Field>
            <Field label="Last name" error={errors.lastName?.message}>{(id) => <Input id={id} autoComplete="family-name" {...register('lastName')} />}</Field>
          </div>
        )}
        <Field label="Email" error={errors.email?.message}>{(id) => <Input id={id} type="email" autoComplete="email" leading={<Mail className="h-4 w-4" />} {...register('email')} />}</Field>
        <Field label="Password" error={errors.password?.message} hint={mode === 'sign-up' ? 'At least 8 characters' : undefined}>
          {(id) => <Input id={id} type="password" autoComplete={mode === 'sign-in' ? 'current-password' : 'new-password'} leading={<Lock className="h-4 w-4" />} {...register('password')} />}
        </Field>
        {mode === 'sign-in' && <p className="-mt-1 text-right text-xs"><Link href="/forgot-password" className="text-muted underline-offset-4 hover:text-ink hover:underline">Forgot password?</Link></p>}
        {error && <motion.p initial={{ opacity: 0, y: -4 }} animate={{ opacity: 1, y: 0 }} role="alert" className="rounded-xl bg-danger/8 px-3 py-2 text-sm text-danger">{error}</motion.p>}
        <Button type="submit" size="lg" className="w-full" loading={isSubmitting} rightIcon={<ArrowRight className="h-4 w-4" />}>
          {mode === 'sign-in' ? 'Sign in' : 'Create account'}
        </Button>
      </motion.form>
      <motion.p variants={fadeUp} className="mt-6 text-center text-sm text-muted">
        {mode === 'sign-in' ? <>New to FitMe? <Link href="/sign-up" className="font-medium text-ink underline underline-offset-4">Create an account</Link></> : <>Already have an account? <Link href="/sign-in" className="font-medium text-ink underline underline-offset-4">Sign in</Link></>}
      </motion.p>
    </motion.div>
  );
}
