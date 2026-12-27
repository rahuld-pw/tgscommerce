'use server';

import type { Route } from 'next';
import { redirect } from 'next/navigation';
import { getSeason, saveMessageCampaign, saveSeason } from '@gk/core';
import { gradeLabel } from '@gk/validators';
import { format, t } from '@/lib/i18n';
import { bool, type FormState, runAdmin, str } from '@/server/admin-action';
import { classesReady } from '@/server/classes';
import { db } from '@/server/db';
import { seasonChanged } from '@/server/season';

const A = t.season.admin;

/** Back-to-school season settings (D-191). */
export async function saveSeasonAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      await saveSeason(ctx, {
        enabled: bool(fd, 'enabled'),
        name: str(fd, 'name') ?? '',
        startsOn: str(fd, 'startsOn') ?? '',
        ordersFrom: str(fd, 'ordersFrom') ?? '',
        message: str(fd, 'message') ?? '',
        path: str(fd, 'path') ?? '/booklists',
      });
      seasonChanged();
      return A.saved;
    },
    ['/', '/booklists', '/admin/season'],
  );
}

/** "Nudge": a draft campaign to the families of one class who have not ordered this season. */
export async function nudgeClassAction(_: FormState, fd: FormData): Promise<FormState> {
  await classesReady();
  let id: string | null = null;
  const state = await runAdmin(
    async (ctx) => {
      const season = await getSeason(db());
      const schoolId = str(fd, 'schoolId') ?? '';
      const g = str(fd, 'grade');
      const grade = g ? Number(g) : null;
      const cls = grade === null ? A.total : gradeLabel(grade);
      const date = new Date(`${season.startsOn}T00:00:00+05:30`).toLocaleDateString('en-IN', {
        day: 'numeric',
        month: 'long',
        timeZone: 'Asia/Kolkata',
      });
      const r = await saveMessageCampaign(ctx, {
        name: format(A.nudgeName, { school: str(fd, 'schoolName') ?? '', class: cls }),
        title: format(A.nudgeTitle, { class: cls }),
        message: format(A.nudgeMessage, { date }),
        path: '/booklists',
        channels: ['push', 'whatsapp', 'email'],
        segment: { schoolId, grade, notOrderedSince: season.ordersFrom },
      });
      id = r.id;
    },
    ['/admin/campaigns'],
  );
  if (id) redirect(`/admin/campaigns/${id}` as Route);
  return state;
}
