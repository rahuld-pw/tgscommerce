import { NextResponse } from 'next/server';
import { requestEmailOtpInput } from '@gk/validators';
import { authService, clientInfo } from '@/server/auth';
import { handleApiError, parseJson } from '@/server/api';

export async function POST(req: Request) {
  const input = await parseJson(req, requestEmailOtpInput);
  if (input instanceof Response) return input;
  try {
    const { email } = await authService().requestEmailOtp(input.email, await clientInfo());
    return NextResponse.json({ email });
  } catch (err) {
    return handleApiError(err);
  }
}
