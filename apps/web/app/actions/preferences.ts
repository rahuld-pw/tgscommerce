'use server';

import { revalidatePath } from 'next/cache';
import { updatePreferences } from '@gk/core';
import { t } from '@/lib/i18n';
import type { FormState } from '@/server/admin-action';
import { clientInfo, requireUser } from '@/server/auth';
import { db } from '@/server/db';

/** The signed-in customer's notification choices (account page). */
export async function savePreferencesAction(_p: FormState, fd: FormData): Promise<FormState> {
  const user = await requireUser('/account');
  const on = (k: string) => fd.get(k) === 'on';
  await updatePreferences(
    db(),
    user.userId,
    { whatsapp: on('whatsapp'), email: on('email'), push: on('push'), marketing: on('marketing') },
    await clientInfo(),
  );
  revalidatePath('/account');
  return { ok: true, message: t.preferences.saved, at: Date.now() };
}
