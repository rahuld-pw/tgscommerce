import { authService, sessionToken } from '@/server/auth';

export async function POST() {
  await authService().logout(await sessionToken());
  return new Response(null, { status: 204 });
}
