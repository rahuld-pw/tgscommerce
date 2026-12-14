import { NextResponse } from 'next/server';
import { passwordLoginInput } from '@gk/validators';
import { authService, clientInfo } from '@/server/auth';
import { handleApiError, parseJson } from '@/server/api';

/** Staff login for the mobile app (store mode / agent mode). */
export async function POST(req: Request) {
  const input = await parseJson(req, passwordLoginInput);
  if (input instanceof Response) return input;
  try {
    const s = await authService().loginWithPassword(input.email, input.password, {
      ...(await clientInfo()),
      client: 'mobile',
    });
    return NextResponse.json({
      token: s.token,
      expiresAt: s.expiresAt.toISOString(),
      user: s.user,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
