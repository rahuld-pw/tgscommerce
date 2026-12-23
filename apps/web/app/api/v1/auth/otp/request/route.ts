import { NextResponse } from 'next/server';
import { requestOtpInput } from '@gk/validators';
import { authService, clientInfo } from '@/server/auth';
import { apiError, handleApiError, parseJson } from '@/server/api';
import { phoneLoginOn } from '@/server/services';

export async function POST(req: Request) {
  const input = await parseJson(req, requestOtpInput);
  if (input instanceof Response) return input;
  // Phone codes are off until SMS is linked (D-166); customers use email codes then.
  if (!(await phoneLoginOn()))
    return apiError(409, 'phone_login_off', 'phone login is not available; use email');
  try {
    const { phone } = await authService().requestOtp(input.phone, await clientInfo());
    return NextResponse.json({ phone });
  } catch (err) {
    return handleApiError(err);
  }
}
