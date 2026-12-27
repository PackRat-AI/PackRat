import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  sendVerificationCodeEmail: vi.fn<(args: { to: string; code: string }) => Promise<void>>(),
  captureApiException: vi.fn(),
  emailOTP: vi.fn((options: unknown) => ({ id: 'email-otp', options })),
}));

vi.mock('@packrat/api/utils/email', () => ({
  sendVerificationCodeEmail: mocks.sendVerificationCodeEmail,
}));
vi.mock('@packrat/api/utils/sentry', () => ({ captureApiException: mocks.captureApiException }));
vi.mock('better-auth/plugins', () => ({ emailOTP: mocks.emailOTP }));

import {
  DISABLED_EMAIL_OTP_PATHS,
  EMAIL_VERIFICATION_OTP,
  emailVerificationOtpPlugin,
  sendEmailVerificationOtp,
} from '../emailVerification';

describe('sendEmailVerificationOtp()', () => {
  beforeEach(() => vi.clearAllMocks());

  it('emails an email-verification code to the address', async () => {
    mocks.sendVerificationCodeEmail.mockResolvedValue(undefined);

    await sendEmailVerificationOtp({ email: 'a@b.co', otp: '123456', type: 'email-verification' });

    expect(mocks.sendVerificationCodeEmail).toHaveBeenCalledWith({ to: 'a@b.co', code: '123456' });
  });

  it.each([
    'sign-in',
    'forget-password',
    'change-email',
  ])('sends nothing for %s codes', async (type) => {
    await sendEmailVerificationOtp({ email: 'a@b.co', otp: '123456', type });

    expect(mocks.sendVerificationCodeEmail).not.toHaveBeenCalled();
  });

  it('reports and rethrows a failed send', async () => {
    const failure = new Error('resend down');
    mocks.sendVerificationCodeEmail.mockRejectedValue(failure);

    await expect(
      sendEmailVerificationOtp({ email: 'a@b.co', otp: '123456', type: 'email-verification' }),
    ).rejects.toBe(failure);
    expect(mocks.captureApiException).toHaveBeenCalledWith({
      error: failure,
      operation: 'auth.sendEmailVerificationOtp',
      tags: { feature: 'emailVerification' },
    });
  });
});

describe('emailVerificationOtpPlugin()', () => {
  it('configures six-digit, 15-minute, hashed codes that replace the verification link', () => {
    emailVerificationOtpPlugin();

    expect(mocks.emailOTP).toHaveBeenCalledWith({
      otpLength: 6,
      expiresIn: 900,
      allowedAttempts: 5,
      storeOTP: 'hashed',
      disableSignUp: true,
      overrideDefaultEmailVerification: true,
      sendVerificationOTP: sendEmailVerificationOtp,
    });
    expect(EMAIL_VERIFICATION_OTP).toEqual({
      length: 6,
      expiresInSeconds: 900,
      allowedAttempts: 5,
    });
  });
});

describe('DISABLED_EMAIL_OTP_PATHS', () => {
  it('closes passwordless sign-in, OTP password reset and OTP email change', () => {
    expect(DISABLED_EMAIL_OTP_PATHS).toEqual(
      expect.arrayContaining([
        '/sign-in/email-otp',
        '/email-otp/request-password-reset',
        '/email-otp/reset-password',
        '/email-otp/change-email',
      ]),
    );
  });

  it('keeps the verification endpoints reachable', () => {
    expect(DISABLED_EMAIL_OTP_PATHS).not.toContain('/email-otp/send-verification-otp');
    expect(DISABLED_EMAIL_OTP_PATHS).not.toContain('/email-otp/verify-email');
  });
});
