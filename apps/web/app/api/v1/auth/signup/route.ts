import { NextResponse } from 'next/server';
import { completeSignup } from '@gk/core';
import { signupDetailsSchema, signupVerifyInput } from '@gk/validators';
import { authService, clientInfo } from '@/server/auth';
import { handleApiError, parseJson } from '@/server/api';
import { CART_HEADER, mergeCartAfterLogin } from '@/server/cart';
import { db } from '@/server/db';

/**
 * App sign-up (D-112): the code sent by /auth/email-otp/request proves the email; then the name
 * and the first student are saved as on the web. An existing account just logs in.
 */
export async function POST(req: Request) {
  const input = await parseJson(req, signupVerifyInput);
  if (input instanceof Response) return input;
  try {
    const info = await clientInfo();
    const s = await authService().verifyEmailOtp(input.email, input.otp, {
      ...info,
      client: 'mobile',
    });
    await completeSignup(
      db(),
      s.user.userId,
      signupDetailsSchema.parse({
        fullName: input.fullName,
        studentName: input.studentName,
        schoolId: input.schoolId,
        grade: input.grade,
        acceptTerms: input.acceptTerms,
      }),
      info,
    );
    const cartToken = req.headers.get(CART_HEADER);
    if (cartToken) await mergeCartAfterLogin(s.user.userId, cartToken);
    return NextResponse.json({
      token: s.token,
      expiresAt: s.expiresAt.toISOString(),
      user: { ...s.user, fullName: s.user.fullName ?? input.fullName },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
