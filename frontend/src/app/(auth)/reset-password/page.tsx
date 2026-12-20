import type { Metadata } from 'next';
import { Suspense } from 'react';
import { ResetPasswordForm } from '@/features/auth/PasswordReset';

export const metadata: Metadata = { title: 'Choose a new password', robots: { index: false } };
export default function Page() {
  return <Suspense><ResetPasswordForm /></Suspense>;
}
