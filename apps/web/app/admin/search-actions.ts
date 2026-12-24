'use server';

import { deleteSearchSynonym, saveSearchSynonym } from '@gk/core';
import { t } from '@/lib/i18n';
import { type FormState, runAdmin, str } from '@/server/admin-action';

/** Add or replace a search word (D-176). */
export async function saveSearchSynonymAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      await saveSearchSynonym(ctx, {
        term: str(fd, 'term') ?? '',
        synonyms: str(fd, 'synonyms') ?? '',
      });
      return t.searchWords.saved;
    },
    ['/admin/search'],
  );
}

export async function deleteSearchSynonymAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      await deleteSearchSynonym(ctx, str(fd, 'id') ?? '');
      return t.searchWords.removed;
    },
    ['/admin/search'],
  );
}
