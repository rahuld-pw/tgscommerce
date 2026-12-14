import { z } from 'zod';
import { emailSchema, otpSchema, phoneSchema } from './common';

export const requestOtpInput = z.object({ phone: phoneSchema });
export const verifyOtpInput = z.object({ phone: phoneSchema, otp: otpSchema });
export const passwordLoginInput = z.object({
  email: emailSchema,
  password: z.string().min(8).max(200),
});

export type RequestOtpInput = z.infer<typeof requestOtpInput>;
export type VerifyOtpInput = z.infer<typeof verifyOtpInput>;
export type PasswordLoginInput = z.infer<typeof passwordLoginInput>;
