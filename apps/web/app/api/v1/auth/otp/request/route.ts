import { NextResponse } from 'next/server';
import { requestOtpInput } from '@gk/validators';
import { authService, clientInfo } from '@/server/auth';
import { handleApiError, parseJson } from '@/server/api';

export async function POST(req: Request) {
  const input = await parseJson(req, requestOtpInput);
  if (input instanceof Response) return input;
  try {
    const { phone } = await authService().requestOtp(input.phone, await clientInfo());
    return NextResponse.json({ phone });
  } catch (err) {
    return handleApiError(err);
  }
}
