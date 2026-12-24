import { z } from 'zod';
import { emailSchema, GRADE_MAX, GRADE_MIN, gradeSchema, otpSchema, phoneSchema } from './common';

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

/** Customer sign-up details (web); the email itself is verified with an email OTP (D-112). */
export const signupDetailsSchema = z.object({
  fullName: z.string().trim().min(2).max(100),
  studentName: z
    .string()
    .trim()
    .max(100)
    .optional()
    .transform((v) => v || undefined),
  schoolId: z
    .union([z.uuid(), z.literal('')])
    .optional()
    .transform((v) => v || undefined),
  grade: z.coerce.number().int().min(GRADE_MIN).max(GRADE_MAX).optional(),
  acceptTerms: z.literal(true),
});
export type SignupDetails = z.infer<typeof signupDetailsSchema>;

/** App sign-up: the emailed code plus the details above, as JSON. */
export const signupVerifyInput = z.object({
  email: emailSchema,
  otp: otpSchema,
  fullName: z.string().trim().min(2).max(100),
  studentName: z.string().trim().max(100).optional(),
  schoolId: z.uuid().optional(),
  grade: gradeSchema.optional(),
  acceptTerms: z.literal(true),
});
export type SignupVerifyInput = z.infer<typeof signupVerifyInput>;
