'use server';

import { redirect } from 'next/navigation';
import type { Route } from 'next';
import {
  type BooklistStatus,
  cancelRefillReminder,
  deleteBooklist,
  importBooklistCsv,
  releasePreorders,
  saveBooklist,
  saveRefillReminder,
  saveShopSettings,
  saveCartReminderSettings,
  linkedChannels,
  REMINDER_CHANNELS,
  DomainError,
} from '@gk/core';
import { isUpiVpa } from '@gk/payments';
import { bool, type FormState, int, paise, percentBp, runAdmin, str } from '@/server/admin-action';
import { format, t } from '@/lib/i18n';
import { notifier } from '@/server/services';

const B = t.growth.booklists;
const LISTS = ['/admin/booklists', '/booklists', '/schools'];

const istEndOfDay = (date: string | undefined) =>
  date && /^\d{4}-\d{2}-\d{2}$/.test(date) ? new Date(`${date}T23:59:59+05:30`) : null;

export async function saveBooklistAction(_: FormState, fd: FormData): Promise<FormState> {
  const id = str(fd, 'id') ?? null;
  let created: string | null = null;
  const state = await runAdmin(async (ctx) => {
    const bp = percentBp(fd, 'earlyBirdPct');
    const saved = await saveBooklist(ctx, {
      id,
      schoolId: str(fd, 'schoolId') ?? '',
      grade: int(fd, 'grade') ?? Number.NaN,
      academicYear: str(fd, 'academicYear') ?? '',
      title: str(fd, 'title') ?? '',
      status: (str(fd, 'status') ?? 'draft') as BooklistStatus,
      preorderOpen: bool(fd, 'preorderOpen'),
      earlyBirdBp: bp ? bp : null,
      earlyBirdUntil: istEndOfDay(str(fd, 'earlyBirdUntil')),
      notes: str(fd, 'notes') ?? null,
    });
    if (!id) created = saved;
  }, LISTS);
  if (created) redirect(`/admin/booklists/${created}` as Route);
  return state;
}

/** Items from the textarea, or from an uploaded CSV file when one is chosen. */
export async function importBooklistAction(
  booklistId: string,
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  return runAdmin(async (ctx) => {
    const file = fd.get('file');
    const csv =
      file instanceof File && file.size > 0
        ? file.size > 512 * 1024
          ? ''
          : await file.text()
        : (str(fd, 'csv') ?? '');
    const n = await importBooklistCsv(ctx, booklistId, csv);
    return format(B.itemsSaved, { n });
  }, LISTS);
}

export async function releasePreordersAction(booklistId: string, _: FormState): Promise<FormState> {
  return runAdmin(async (ctx) => {
    const n = await releasePreorders(ctx, booklistId);
    return format(B.released, { n });
  }, LISTS);
}

export async function deleteBooklistAction(booklistId: string, _: FormState): Promise<FormState> {
  const state = await runAdmin(async (ctx) => {
    await deleteBooklist(ctx, booklistId);
    return B.removed;
  }, LISTS);
  if (state?.ok) redirect('/admin/booklists' as Route);
  return state;
}

// ---------------------------------------------------------------- shop settings

/** Cart reminders (D-157): only channels with a linked provider can be switched on. */
export async function saveCartRemindersAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      const channels = fd
        .getAll('channels')
        .map(String)
        .filter((c): c is (typeof REMINDER_CHANNELS)[number] =>
          (REMINDER_CHANNELS as readonly string[]).includes(c),
        );
      await saveCartReminderSettings(
        ctx,
        { enabled: bool(fd, 'enabled'), delayHours: int(fd, 'delayHours') ?? 0, channels },
        linkedChannels(await notifier()),
      );
    },
    ['/admin/settings'],
  );
}

export async function saveShopSettingsAction(
  section: 'payments' | 'loyalty' | 'approvals',
  _: FormState,
  fd: FormData,
): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      const upiVpa = str(fd, 'upiVpa') ?? '';
      if (section === 'payments' && upiVpa && !isUpiVpa(upiVpa))
        throw new DomainError('invalid', t.growth.settings.upiVpaBad, 422);
      if (section === 'approvals')
        await saveShopSettings(ctx, {
          approvalOfferBp: percentBp(fd, 'offerPct'),
          approvalOfferFlatPaise: paise(fd, 'offerFlat'),
          approvalWriteOffPaise: paise(fd, 'writeOff'),
          approvalRefundPaise: paise(fd, 'refund'),
        });
      else if (section === 'payments')
        await saveShopSettings(ctx, {
          codEnabled: bool(fd, 'codEnabled'),
          codMaxOrderPaise: paise(fd, 'codMax'),
          payAtStoreEnabled: bool(fd, 'payAtStoreEnabled'),
          payAtStoreMaxPaise: paise(fd, 'payAtStoreMax'),
          pickupExpiryDays: int(fd, 'pickupExpiryDays'),
          preorderHoldDays: int(fd, 'preorderHoldDays'),
          sizeStepMonths: int(fd, 'sizeStepMonths'),
          upiVpa,
          upiPayeeName: str(fd, 'upiPayeeName') ?? '',
        });
      else
        await saveShopSettings(ctx, {
          loyaltyEnabled: bool(fd, 'loyaltyEnabled'),
          loyaltyEarnBp: percentBp(fd, 'earnPct'),
          loyaltyPointPaise: paise(fd, 'pointValue'),
          loyaltyMinRedeem: int(fd, 'minRedeem'),
          referralReferrerPoints: int(fd, 'referrer'),
          referralRefereePoints: int(fd, 'referee'),
          silverPoints: int(fd, 'silverPoints'),
          goldPoints: int(fd, 'goldPoints'),
          silverBonusBp: percentBp(fd, 'silverBonus'),
          goldBonusBp: percentBp(fd, 'goldBonus'),
          birthdayEnabled: bool(fd, 'birthdayEnabled'),
          birthdayTreatPaise: paise(fd, 'birthdayTreat'),
          birthdayMinOrderPaise: paise(fd, 'birthdayMinOrder'),
          birthdayValidDays: int(fd, 'birthdayValidDays'),
        });
      return t.growth.settings.saved;
    },
    ['/admin/settings', '/checkout', '/account'],
  );
}

// ---------------------------------------------------------------- refill reminders

export async function saveRefillAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      await saveRefillReminder(ctx, {
        title: str(fd, 'title') ?? '',
        message: str(fd, 'message') ?? '',
        link: str(fd, 'link') ?? '',
        categoryId: str(fd, 'categoryId') ?? null,
        schoolId: str(fd, 'schoolId') ?? null,
        gradeMin: int(fd, 'gradeMin') ?? null,
        gradeMax: int(fd, 'gradeMax') ?? null,
        sendOn: str(fd, 'sendOn') ?? '',
      });
    },
    ['/admin/refills'],
  );
}

export async function cancelRefillAction(id: string, _: FormState): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      await cancelRefillReminder(ctx, id);
      return t.growth.refills.cancelled;
    },
    ['/admin/refills'],
  );
}
