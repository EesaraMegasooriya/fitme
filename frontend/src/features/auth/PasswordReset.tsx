'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useQueryClient } from '@tanstack/react-query';
import { motion } from 'motion/react';
import { ArrowRight, Lock, Mail, MailCheck } from 'lucide-react';
import { api, errorMessage } from '@/lib/api';
import { fadeUp, stagger } from '@/lib/motion';
import { useStudio } from '@/stores/studio';
import { Button, Field, Input, Notice } from '@/components/ui';

export function ForgotPasswordForm() {
  const [email, setEmail] = useState('');
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState<null | 'dev-console' | 'unavailable' | 'email'>(null);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!/^\S+@\S+\.\S+$/.test(email)) { setError('Enter a valid email'); return; }
    setBusy(true); setError(null);
    try { setSent((await api.post<{ ok: true; delivery: 'dev-console' | 'unavailable' | 'email' }>('/api/auth/forgot-password', { email })).delivery); }
    catch (err) { setError(errorMessage(err)); }
    setBusy(false);
  };
  return (
    <motion.div variants={stagger(0.06)} initial="hidden" animate="show">
      <motion.p variants={fadeUp} className="eyebrow">Account recovery</motion.p>
      <motion.h1 variants={fadeUp} className="mt-2 font-display text-[44px] leading-[1.02]">Reset your password</motion.h1>
      {sent ? (
        <motion.div variants={fadeUp} className="mt-8 space-y-4">
          <Notice icon={<MailCheck className="h-4 w-4" />}>If an account exists for <strong>{email}</strong>, a reset link has been created. It works once and expires in 30 minutes.</Notice>
          {sent === 'dev-console' && <Notice tone="warning">Development mode: no email service is configured, so the link was printed in the backend server log.</Notice>}
          {sent === 'unavailable' && <Notice tone="warning">Email delivery isn’t configured on this server yet. Please contact the administrator.</Notice>}
          <Link href="/sign-in" className="block text-center text-sm font-medium underline underline-offset-4">Back to sign in</Link>
        </motion.div>
      ) : (
        <motion.form variants={fadeUp} onSubmit={submit} className="mt-8 space-y-4" noValidate>
          <Field label="Email" error={error ?? undefined}>{(id) => <Input id={id} type="email" autoComplete="email" leading={<Mail className="h-4 w-4" />} value={email} onChange={(e) => setEmail(e.target.value)} />}</Field>
          <Button type="submit" size="lg" className="w-full" loading={busy} rightIcon={<ArrowRight className="h-4 w-4" />}>Send reset link</Button>
          <p className="text-center text-sm text-muted"><Link href="/sign-in" className="font-medium text-ink underline underline-offset-4">Back to sign in</Link></p>
        </motion.form>
      )}
    </motion.div>
  );
}

export function ResetPasswordForm() {
  const params = useSearchParams();
  const router = useRouter();
  const qc = useQueryClient();
  const token = params.get('token') ?? '';
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password.length < 8) { setError('Use at least 8 characters'); return; }
    if (password !== confirm) { setError('Passwords don’t match'); return; }
    setBusy(true); setError(null);
    try {
      await api.post('/api/auth/reset-password', { token, password });
      useStudio.getState().clear();
      qc.clear();
      router.replace('/dashboard');
      router.refresh();
    } catch (err) { setError(errorMessage(err)); setBusy(false); }
  };
  return (
    <motion.div variants={stagger(0.06)} initial="hidden" animate="show">
      <motion.p variants={fadeUp} className="eyebrow">Account recovery</motion.p>
      <motion.h1 variants={fadeUp} className="mt-2 font-display text-[44px] leading-[1.02]">Choose a new password</motion.h1>
      {!token ? (
        <motion.div variants={fadeUp} className="mt-8 space-y-4">
          <Notice tone="warning">This reset link is incomplete. Request a new one.</Notice>
          <Link href="/forgot-password"><Button variant="outline" className="w-full">Request a new link</Button></Link>
        </motion.div>
      ) : (
        <motion.form variants={fadeUp} onSubmit={submit} className="mt-8 space-y-4" noValidate>
          <Field label="New password" hint="At least 8 characters">{(id) => <Input id={id} type="password" autoComplete="new-password" leading={<Lock className="h-4 w-4" />} value={password} onChange={(e) => setPassword(e.target.value)} />}</Field>
          <Field label="Confirm password">{(id) => <Input id={id} type="password" autoComplete="new-password" leading={<Lock className="h-4 w-4" />} value={confirm} onChange={(e) => setConfirm(e.target.value)} />}</Field>
          {error && <p role="alert" className="rounded-md bg-danger/8 px-3 py-2 text-sm text-danger">{error} {/expired|invalid/i.test(error) && <Link href="/forgot-password" className="underline">Request a new link</Link>}</p>}
          <Button type="submit" size="lg" className="w-full" loading={busy} rightIcon={<ArrowRight className="h-4 w-4" />}>Set password and sign in</Button>
          <p className="text-xs text-muted">All your other sessions will be signed out.</p>
        </motion.form>
      )}
    </motion.div>
  );
}
