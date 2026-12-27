import { getEnv } from '@packrat/api/utils/env-validation';

export async function sendEmail({
  to,
  subject,
  html,
  text,
}: {
  to: string;
  subject: string;
  html: string;
  /** Plain-text alternative; improves deliverability and accessibility. */
  text?: string;
}): Promise<void> {
  const { RESEND_API_KEY, EMAIL_FROM } = getEnv();
  const { Resend } = await import('resend');
  const resendClient = new Resend(RESEND_API_KEY);

  await resendClient.emails.send({
    from: `PackRat <${EMAIL_FROM}>`,
    to,
    subject,
    html,
    ...(text ? { text } : {}),
  });
}

// Send the sign-up verification code
export async function sendVerificationCodeEmail({
  to,
  code,
}: {
  to: string;
  code: string;
}): Promise<void> {
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <p>Your PackRat verification code is:</p>
      <div style="text-align: center; margin: 24px 0;">
        <div style="background-color: #f4f4f4; padding: 16px; font-size: 32px; letter-spacing: 8px; font-weight: bold;">
          ${code}
        </div>
      </div>
      <p>Enter it in PackRat to finish creating your account. The code expires in 15 minutes.</p>
      <p>If you didn't sign up for PackRat, you can ignore this email.</p>
    </div>
  `;
  const text = `Your PackRat verification code is ${code}.\n\nEnter it in PackRat to finish creating your account. The code expires in 15 minutes.\n\nIf you didn't sign up for PackRat, you can ignore this email.`;

  await sendEmail({ to, subject: `${code} is your PackRat verification code`, html, text });
}

// Send a password reset email
export async function sendPasswordResetEmail({
  to,
  code,
}: {
  to: string;
  code: string;
}): Promise<void> {
  const html = `
    <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
      <h2>Reset Your Password</h2>
      <p>You requested to reset your password for your PackRat account. Enter the code below to set a new password:</p>
      <div style="text-align: center; margin: 30px 0;">
        <div style="background-color: #f4f4f4; padding: 15px; font-size: 24px; letter-spacing: 5px; font-weight: bold;">
          ${code}
        </div>
      </div>
      <p>This code will expire in 1 hour.</p>
      <p>If you didn't request a password reset, you can safely ignore this email.</p>
      <p>Best regards,<br>The PackRat Team</p>
    </div>
  `;

  await sendEmail({ to, subject: 'Reset Your PackRat Password', html });
}
