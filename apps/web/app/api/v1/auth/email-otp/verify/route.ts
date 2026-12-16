import { NextResponse } from 'next/server';
import { verifyEmailOtpInput } from '@gk/validators';
import { authService, clientInfo } from '@/server/auth';
import { handleApiError, parseJson } from '@/server/api';
import { CART_HEADER, mergeCartAfterLogin } from '@/server/cart';

/** Mobile email login: returns a bearer token (web uses the cookie-based server action). */
export async function POST(req: Request) {
  const input = await parseJson(req, verifyEmailOtpInput);
  if (input instanceof Response) return input;
  try {
    const s = await authService().verifyEmailOtp(input.email, input.otp, {
      ...(await clientInfo()),
      client: 'mobile',
    });
    const cartToken = req.headers.get(CART_HEADER);
    if (cartToken) await mergeCartAfterLogin(s.user.userId, cartToken);
    return NextResponse.json({
      token: s.token,
      expiresAt: s.expiresAt.toISOString(),
      user: s.user,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
