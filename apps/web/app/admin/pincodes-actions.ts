'use server';

import { importPincodes, invalid, savePincode } from '@gk/core';
import { format, t } from '@/lib/i18n';
import { type FormState, runAdmin } from '@/server/admin-action';
import { geo } from '@/server/services';

const P = t.pincodes;
const text = (fd: FormData, k: string) => String(fd.get(k) ?? '').trim();
const num = (fd: FormData, k: string) => (text(fd, k) === '' ? null : Number(text(fd, k)));

/** Add or correct one pincode; the map fills in what is left blank (D-199). */
export async function savePincodeAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      const r = await savePincode(
        ctx,
        {
          pincode: text(fd, 'pincode'),
          city: text(fd, 'city') || null,
          state: text(fd, 'state') || null,
          lat: num(fd, 'lat'),
          lng: num(fd, 'lng'),
        },
        await geo(),
      );
      return format(r.lat == null ? P.savedNoCoords : P.saved, {
        pincode: r.pincode,
        city: r.city,
        state: r.state,
      });
    },
    ['/admin/pincodes'],
  );
}

/** Upload the India Post directory (or a short pincode list) as CSV. */
export async function importPincodesAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      const file = fd.get('file');
      if (!(file instanceof File) || file.size === 0) throw invalid(P.noFile);
      const r = await importPincodes(ctx, await file.text());
      return format(P.imported, { n: r.saved, coords: r.withCoords, skipped: r.skipped });
    },
    ['/admin/pincodes'],
  );
}
