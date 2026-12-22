'use server';

import { getSiteBrand, invalid, saveSiteBrand, saveSiteContent } from '@gk/core';
import { MAX_FAVICON_BYTES, MAX_LOGO_BYTES } from '@gk/validators';
import { POLICY_KEYS, siteContentSchema } from '@gk/validators';
import { type FormState, runAdmin } from '@/server/admin-action';
import { brandChanged } from '@/server/brand';
import { siteContentChanged } from '@/server/legal';
import { t } from '@/lib/i18n';

const s = (fd: FormData, k: string) => String(fd.get(k) ?? '');

/** Save footer, contact, business details and policies (every shop page shows the footer). */
export async function saveSiteContentAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      const input = {
        footerBlurb: s(fd, 'footerBlurb'),
        contact: {
          email: s(fd, 'contact.email').trim(),
          phone: s(fd, 'contact.phone'),
          whatsapp: s(fd, 'contact.whatsapp'),
          address: s(fd, 'contact.address'),
          hours: s(fd, 'contact.hours'),
        },
        business: {
          entity: s(fd, 'business.entity'),
          address: s(fd, 'business.address'),
          city: s(fd, 'business.city'),
          gstin: s(fd, 'business.gstin'),
          grievanceName: s(fd, 'business.grievanceName'),
          grievanceEmail: s(fd, 'business.grievanceEmail').trim(),
        },
        policies: Object.fromEntries(POLICY_KEYS.map((k) => [k, { body: s(fd, `policies.${k}`) }])),
      };
      const check = siteContentSchema.safeParse(input);
      if (!check.success) {
        const fields = [...new Set(check.error.issues.map((i) => i.path.join('.')))];
        throw invalid(`${t.content.invalid} (${fields.join(', ')})`);
      }
      await saveSiteContent(ctx, input);
      siteContentChanged();
      return t.content.saved;
    },
    ['/admin/content', '/'],
  );
}

/** Shop name and logo (D-122). A new logo replaces the old one; "remove" goes back to the default mark. */
export async function saveBrandAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      const file = fd.get('logo');
      let logo: Uint8Array | null | undefined;
      if (file instanceof File && file.size > 0) {
        if (file.size > MAX_LOGO_BYTES) throw invalid(t.content.logoTooLarge);
        logo = new Uint8Array(await file.arrayBuffer());
      } else if (fd.get('removeLogo') === 'on') {
        logo = null;
      }
      const icon = fd.get('favicon');
      let favicon: Uint8Array | null | undefined;
      if (icon instanceof File && icon.size > 0) {
        if (icon.size > MAX_FAVICON_BYTES) throw invalid(t.content.faviconTooLarge);
        favicon = new Uint8Array(await icon.arrayBuffer());
      } else if (fd.get('removeFavicon') === 'on') {
        favicon = null;
      }
      try {
        await saveSiteBrand(ctx, {
          shopName: s(fd, 'shopName'),
          showName: fd.get('showName') === 'on',
          logo,
          favicon,
        });
      } catch (e) {
        const m = e instanceof Error ? e.message : '';
        if (m.includes('logo')) throw invalid(t.content.logoInvalid);
        if (m.includes('favicon')) throw invalid(t.content.faviconInvalid);
        throw e;
      }
      brandChanged();
      return t.content.brandSaved;
    },
    ['/admin/content', '/', '/admin'],
  );
}

/** Search engine settings (D-137): description, keywords, verification codes, indexing switch. */
export async function saveSeoAction(_: FormState, fd: FormData): Promise<FormState> {
  return runAdmin(
    async (ctx) => {
      const current = await getSiteBrand(ctx.db);
      try {
        await saveSiteBrand(ctx, {
          shopName: current.shopName,
          showName: current.showName,
          seo: {
            description: s(fd, 'description'),
            keywords: s(fd, 'keywords'),
            googleVerification: s(fd, 'googleVerification'),
            bingVerification: s(fd, 'bingVerification'),
            allowIndexing: fd.get('allowIndexing') === 'on',
          },
        });
      } catch (e) {
        if (e instanceof Error && e.message.includes('not valid'))
          throw invalid(t.content.seoInvalid);
        throw e;
      }
      brandChanged();
      return t.content.seoSaved;
    },
    ['/admin/content', '/'],
  );
}
