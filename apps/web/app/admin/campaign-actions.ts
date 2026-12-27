'use server';

import type { Route } from 'next';
import { redirect } from 'next/navigation';
import {
  cancelMessageCampaign,
  invalid,
  linkedChannels,
  runMessageCampaigns,
  saveMessageCampaign,
  scheduleMessageCampaign,
  testMessageCampaign,
} from '@gk/core';
import { fromIst } from '@gk/pricing';
import { CAMPAIGN_CHANNELS, type CampaignChannel, type CampaignSegment } from '@gk/validators';
import { format, t } from '@/lib/i18n';
import { type FormState, int, runAdmin, str } from '@/server/admin-action';
import { db } from '@/server/db';
import { notifier, sendSoon } from '@/server/services';

const C = t.campaigns;
const PATHS = ['/admin/campaigns'];

function segmentFrom(fd: FormData): CampaignSegment {
  const kids = str(fd, 'hasChildren');
  return {
    schoolId: str(fd, 'schoolId') ?? null,
    grade: str(fd, 'grade') ? (int(fd, 'grade') ?? null) : null,
    city: str(fd, 'city') ?? null,
    orderedSince: str(fd, 'orderedSince') ?? null,
    notOrderedSince: str(fd, 'notOrderedSince') ?? null,
    hasChildren: kids === 'yes' ? true : kids === 'no' ? false : null,
  };
}

/** Create or edit a campaign (D-189). */
export async function saveCampaignAction(_: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, 'id') ?? null;
  let created: string | null = null;
  const state = await runAdmin(async (ctx) => {
    const channels = fd
      .getAll('channels')
      .map(String)
      .filter((c): c is CampaignChannel => (CAMPAIGN_CHANNELS as readonly string[]).includes(c));
    const r = await saveMessageCampaign(ctx, {
      id,
      name: str(fd, 'name') ?? '',
      title: str(fd, 'title') ?? '',
      message: str(fd, 'message') ?? '',
      path: str(fd, 'path') ?? '/',
      channels,
      segment: segmentFrom(fd),
    });
    if (!id) created = r.id;
    return C.saved;
  }, PATHS);
  if (created) redirect(`/admin/campaigns/${created}` as Route);
  return state;
}

export async function testCampaignAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(async (ctx) => {
    const n = await testMessageCampaign(ctx, str(fd, 'id') ?? '', linkedChannels(await notifier()));
    sendSoon();
    return format(C.testSent, { n });
  }, PATHS);
}

export async function scheduleCampaignAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(async (ctx) => {
    const id = str(fd, 'id') ?? '';
    const raw = str(fd, 'at');
    let at: Date | null = null;
    if (raw) {
      try {
        at = fromIst(raw);
      } catch {
        throw invalid('not a date/time');
      }
    }
    await scheduleMessageCampaign(ctx, id, at);
    if (!at) {
      // Send now rather than waiting for the hourly job.
      await runMessageCampaigns(db(), {
        now: new Date(),
        linked: linkedChannels(await notifier()),
      });
      sendSoon();
      return C.sendingNow;
    }
    return C.scheduled;
  }, PATHS);
}

export async function cancelCampaignAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(async (ctx) => {
    await cancelMessageCampaign(ctx, str(fd, 'id') ?? '');
    return C.cancelled;
  }, PATHS);
}
