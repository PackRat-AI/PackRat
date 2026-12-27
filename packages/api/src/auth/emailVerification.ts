/**
 * Email verification on email/password sign-up (docs/features/email-verification.md):
 * a six-digit emailed code, wired into Better Auth through the email-OTP plugin.
 */

import { sendVerificationCodeEmail } from '@packrat/api/utils/email';
import { captureApiException } from '@packrat/api/utils/sentry';
import { emailOTP } from 'better-auth/plugins';

export const EMAIL_VERIFICATION_OTP = Object.freeze({
  length: 6,
  expiresInSeconds: 15 * 60,
  allowedAttempts: 5,
} as const);

/**
 * Endpoints the email-OTP plugin adds that PackRat does not offer: passwordless
 * sign-in, OTP password reset and OTP email change. Only the verification
 * endpoints stay reachable.
 */
export const DISABLED_EMAIL_OTP_PATHS = Object.freeze([
  '/sign-in/email-otp',
  '/email-otp/request-password-reset',
  '/forget-password/email-otp',
  '/email-otp/reset-password',
  '/email-otp/request-email-change',
  '/email-otp/change-email',
  '/email-otp/create-verification-otp',
  '/email-otp/get-verification-otp',
] as const);

/**
 * Sends the six-digit code. Only `email-verification` codes are ever emailed;
 * the other OTP types belong to endpoints listed in DISABLED_EMAIL_OTP_PATHS.
 */
export async function sendEmailVerificationOtp({
  email,
  otp,
  type,
}: {
  email: string;
  otp: string;
  type: string;
}): Promise<void> {
  if (type !== 'email-verification') return;
  try {
    await sendVerificationCodeEmail({ to: email, code: otp });
  } catch (error) {
    captureApiException({
      error,
      operation: 'auth.sendEmailVerificationOtp',
      tags: { feature: 'emailVerification' },
    });
    throw error;
  }
}

/**
 * The email-OTP plugin. It takes over Better Auth's default verification
 * email, so sign-up and an unverified sign-in send a code rather than a link.
 */
export function emailVerificationOtpPlugin() {
  return emailOTP({
    otpLength: EMAIL_VERIFICATION_OTP.length,
    expiresIn: EMAIL_VERIFICATION_OTP.expiresInSeconds,
    allowedAttempts: EMAIL_VERIFICATION_OTP.allowedAttempts,
    storeOTP: 'hashed',
    disableSignUp: true,
    overrideDefaultEmailVerification: true,
    sendVerificationOTP: sendEmailVerificationOtp,
  });
}
