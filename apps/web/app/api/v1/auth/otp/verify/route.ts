import { NextResponse } from 'next/server';
import { verifyOtpInput } from '@gk/validators';
import { authService, clientInfo } from '@/server/auth';
import { handleApiError, parseJson } from '@/server/api';
import { CART_HEADER, mergeCartAfterLogin } from '@/server/cart';

/** Mobile login: returns a bearer token (web uses the cookie-based server action instead). */
export async function POST(req: Request) {
  const input = await parseJson(req, verifyOtpInput);
  if (input instanceof Response) return input;
  try {
    const s = await authService().verifyOtp(input.phone, input.otp, {
      ...(await clientInfo()),
      client: 'mobile',
    });
    // A guest cart from the app (X-Cart-Token) joins the user's cart.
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
