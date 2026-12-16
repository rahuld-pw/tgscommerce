import { agentDrops } from '@gk/core';
import { fxRoute } from '@/server/api-fx';

export const dynamic = 'force-dynamic';

/** The signed-in agent's drops: open ones plus today's finished ones. */
export async function GET() {
  return fxRoute(async ({ ctx, user }) => ({
    drops: await agentDrops((await ctx()).db, { userId: user.userId, roles: user.roles }),
  }));
}
