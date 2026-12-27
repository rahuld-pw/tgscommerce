import 'server-only';
import { cookies, headers } from 'next/headers';
import { deviceOf, type FunnelStep, isBotAgent, recordFunnelStep } from '@gk/core';
import { logger } from '@gk/logger';
import { currentUser } from './auth';
import { db } from './db';

/** Funnel session cookie (D-192): a random id the browser makes; never a user id. */
export const FUNNEL_COOKIE = 'gk_fs';

/**
 * Record a funnel step for the current browser from a server action. Silent: analytics never
 * breaks shopping, and nothing is written for bots or browsers without the cookie.
 */
export async function trackStep(step: FunnelStep): Promise<void> {
  try {
    const sid = (await cookies()).get(FUNNEL_COOKIE)?.value;
    const ua = (await headers()).get('user-agent');
    if (!sid || isBotAgent(ua)) return;
    const user = await currentUser();
    await recordFunnelStep(db(), {
      sessionId: sid,
      step,
      device: deviceOf(ua),
      userId: user?.userId,
    });
  } catch (e) {
    logger.warn({ err: e }, 'funnel step not recorded');
  }
}
