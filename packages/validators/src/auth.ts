import { z } from 'zod';
import { emailSchema, otpSchema, phoneSchema } from './common';

export const requestOtpInput = z.object({ phone: phoneSchema });
export const verifyOtpInput = z.object({ phone: phoneSchema, otp: otpSchema });
export const requestEmailOtpInput = z.object({ email: emailSchema });
export const verifyEmailOtpInput = z.object({ email: emailSchema, otp: otpSchema });
export const loginMethodsResponse = z
  .object({ customer: z.enum(['phone', 'email', 'both']) })
  .meta({ id: 'LoginMethods' });
export const passwordLoginInput = z.object({
  email: emailSchema,
  password: z.string().min(8).max(200),
});

export type RequestOtpInput = z.infer<typeof requestOtpInput>;
export type VerifyOtpInput = z.infer<typeof verifyOtpInput>;
export type RequestEmailOtpInput = z.infer<typeof requestEmailOtpInput>;
export type VerifyEmailOtpInput = z.infer<typeof verifyEmailOtpInput>;
export type LoginMethods = z.infer<typeof loginMethodsResponse>;
export type PasswordLoginInput = z.infer<typeof passwordLoginInput>;
