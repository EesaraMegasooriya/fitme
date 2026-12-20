import type { Metadata } from 'next';
import { ForgotPasswordForm } from '@/features/auth/PasswordReset';

export const metadata: Metadata = { title: 'Reset password' };
export default function Page() {
  return <ForgotPasswordForm />;
}
