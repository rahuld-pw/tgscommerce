'use server';

import { retryNotification, updateTemplate } from '@gk/core';
import { t } from '@/lib/i18n';
import { type FormState, nullable, runAdmin, str } from '@/server/admin-action';

type Action = (prev: FormState, fd: FormData) => Promise<FormState>;
const PATHS = ['/admin/notifications'];

export const retryNotificationAction: Action = async (_p, fd) =>
  runAdmin(async (ctx) => {
    await retryNotification(ctx, str(fd, 'id') ?? '');
    return t.notify.retried;
  }, PATHS);

export const saveTemplateAction: Action = async (_p, fd) =>
  runAdmin(async (ctx) => {
    await updateTemplate(ctx, {
      id: str(fd, 'id') ?? '',
      subject: nullable(fd, 'subject'),
      body: String(fd.get('body') ?? ''),
      providerTemplateId: nullable(fd, 'providerTemplateId'),
      active: fd.get('active') === 'on',
    });
    return t.notify.saved;
  }, PATHS);
