import Link from 'next/link';
import type { Route } from 'next';
import { getSiteBrand, getSiteContent } from '@gk/core';
import { POLICY_KEYS, type PolicyKey } from '@gk/validators';
import { Card, CardTitle } from '@gk/ui';
import { saveBrandAction, saveSeoAction, saveSiteContentAction } from '@/app/admin/content-actions';
import { AdminForm } from '@/components/admin/admin-form';
import { Check, Field, Grid } from '@/components/admin/fields';
import { BrandMark } from '@/components/panel/brand-mark';
import { faviconUrl, logoUrl } from '@/server/brand';
import { env } from '@/server/env';
import { policyDate } from '@/components/legal-page';
import { format, t } from '@/lib/i18n';
import { pageAdmin } from '@/server/admin-page';
import { db } from '@/server/db';

const POLICY_PATH: Record<PolicyKey, string> = {
  privacy: '/privacy',
  terms: '/terms',
  shipping: '/policies/shipping',
  returns: '/policies/returns',
};

function Area({
  name,
  label,
  defaultValue,
  rows = 3,
  hint,
  placeholder,
}: {
  name: string;
  label: string;
  defaultValue: string;
  rows?: number;
  hint?: string;
  placeholder?: string;
}) {
  const id = `f-${name}`;
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="text-sm font-medium text-ink-900">
        {label}
      </label>
      <textarea
        id={id}
        name={name}
        rows={rows}
        defaultValue={defaultValue}
        placeholder={placeholder}
        className="w-full rounded-xl border border-ink-300 bg-white px-3.5 py-2.5 text-sm"
      />
      {hint && <p className="text-xs leading-snug text-ink-500">{hint}</p>}
    </div>
  );
}

/** Footer, contact details, business details and policy pages (D-113). */
export default async function ContentPage() {
  await pageAdmin();
  const [c, brand] = await Promise.all([getSiteContent(db()), getSiteBrand(db())]);
  const C = t.content;
  return (
    <div className="space-y-5">
      <div className="space-y-1">
        <h1>{C.title}</h1>
        <p className="max-w-3xl text-sm text-ink-500">{C.intro}</p>
      </div>
      <Card className="space-y-4" data-testid="brand-card">
        <div className="space-y-1">
          <CardTitle>{C.brandTitle}</CardTitle>
          <p className="text-xs text-ink-500">{C.brandHint}</p>
        </div>
        <AdminForm
          action={saveBrandAction}
          encType="multipart/form-data"
          submitLabel={C.saveBrand}
          className="space-y-4"
        >
          <div className="flex flex-wrap items-center gap-4 rounded-xl border border-ink-100 bg-canvas p-4">
            <BrandMark logoUrl={brand.logo ? logoUrl(brand.logo.version) : null} />
            <span className="font-display text-lg font-extrabold text-ink-900">
              {brand.shopName || t.app.name}
            </span>
            <span className="text-xs text-ink-500">
              {brand.logo ? C.logoCurrent : C.logoDefault}
            </span>
          </div>
          <Grid>
            <Field
              name="shopName"
              label={C.shopName}
              defaultValue={brand.shopName}
              placeholder={t.app.name}
              hint={C.shopNameHint}
            />
            <div className="space-y-1.5">
              <label htmlFor="f-logo" className="text-sm font-medium text-ink-900">
                {C.logo}
              </label>
              <input
                id="f-logo"
                name="logo"
                type="file"
                accept="image/png,image/jpeg,image/webp"
                className="block text-sm"
              />
              <p className="text-xs leading-snug text-ink-500">{C.logoHint}</p>
            </div>
            <div className="space-y-1.5">
              <label
                htmlFor="f-favicon"
                className="flex items-center gap-2 text-sm font-medium text-ink-900"
              >
                {/* eslint-disable-next-line @next/next/no-img-element -- tiny same-origin icon */}
                <img
                  src={brand.favicon ? faviconUrl(brand.favicon.version) : '/icons/favicon.png'}
                  alt=""
                  width={20}
                  height={20}
                  className="size-5 rounded"
                />
                {C.favicon}
                <span className="text-xs font-normal text-ink-500">
                  ({brand.favicon ? C.faviconCurrent : C.faviconDefault})
                </span>
              </label>
              <input
                id="f-favicon"
                name="favicon"
                type="file"
                accept="image/png,image/x-icon,.ico"
                className="block text-sm"
              />
              <p className="text-xs leading-snug text-ink-500">{C.faviconHint}</p>
            </div>
          </Grid>
          <div className="flex flex-wrap gap-x-6 gap-y-2">
            <Check name="showName" label={C.showName} defaultChecked={brand.showName} />
            {brand.logo && <Check name="removeLogo" label={C.removeLogo} />}
            {brand.favicon && <Check name="removeFavicon" label={C.removeFavicon} />}
          </div>
        </AdminForm>
      </Card>
      <Card className="space-y-4" data-testid="seo-card">
        <div className="space-y-1">
          <CardTitle>{C.seoTitle}</CardTitle>
          <p className="max-w-3xl text-xs text-ink-500">{C.seoHint}</p>
          <p className="text-xs text-ink-500">
            {format(C.seoLinks, {
              sitemap: `${env().APP_URL}/sitemap.xml`,
              robots: `${env().APP_URL}/robots.txt`,
            })}
          </p>
        </div>
        <AdminForm action={saveSeoAction} submitLabel={C.saveSeo} className="space-y-4">
          <Area
            name="description"
            label={C.seoDescription}
            defaultValue={brand.seo.description}
            placeholder={t.app.tagline}
            hint={C.seoDescriptionHint}
          />
          <Field
            name="keywords"
            label={C.seoKeywords}
            defaultValue={brand.seo.keywords}
            hint={C.seoKeywordsHint}
          />
          <Grid>
            <Field
              name="googleVerification"
              label={C.googleVerification}
              defaultValue={brand.seo.googleVerification}
              hint={C.verificationHint}
            />
            <Field
              name="bingVerification"
              label={C.bingVerification}
              defaultValue={brand.seo.bingVerification}
              hint={C.verificationHint}
            />
          </Grid>
          <Check
            name="allowIndexing"
            label={C.allowIndexing}
            defaultChecked={brand.seo.allowIndexing}
          />
          <p className="-mt-2 text-xs text-ink-500">{C.allowIndexingHint}</p>
        </AdminForm>
      </Card>
      <AdminForm action={saveSiteContentAction} className="space-y-6">
        <div className="grid gap-6 xl:grid-cols-2">
          <Card className="space-y-4">
            <CardTitle>{C.footer}</CardTitle>
            <Area
              name="footerBlurb"
              label={C.footerBlurb}
              defaultValue={c.footerBlurb}
              placeholder={t.footer.blurb}
              hint={C.footerBlurbHint}
            />
            <CardTitle className="pt-2">{C.contact}</CardTitle>
            <Grid>
              <Field
                name="contact.email"
                type="email"
                label={C.email}
                defaultValue={c.contact.email}
              />
              <Field name="contact.phone" label={C.phone} defaultValue={c.contact.phone} />
              <Field name="contact.whatsapp" label={C.whatsapp} defaultValue={c.contact.whatsapp} />
              <Field
                name="contact.hours"
                label={C.hours}
                defaultValue={c.contact.hours}
                placeholder={C.hoursPlaceholder}
              />
            </Grid>
            <Area
              name="contact.address"
              label={C.address}
              defaultValue={c.contact.address}
              rows={2}
            />
          </Card>
          <Card className="space-y-4">
            <div className="space-y-1">
              <CardTitle>{C.business}</CardTitle>
              <p className="text-xs text-ink-500">{C.businessHint}</p>
            </div>
            <Field name="business.entity" label={C.entity} defaultValue={c.business.entity} />
            <Area
              name="business.address"
              label={C.businessAddress}
              defaultValue={c.business.address}
              rows={2}
            />
            <Grid>
              <Field name="business.city" label={C.city} defaultValue={c.business.city} />
              <Field name="business.gstin" label={C.gstin} defaultValue={c.business.gstin} />
              <Field
                name="business.grievanceName"
                label={C.grievanceName}
                defaultValue={c.business.grievanceName}
              />
              <Field
                name="business.grievanceEmail"
                type="email"
                label={C.grievanceEmail}
                defaultValue={c.business.grievanceEmail}
              />
            </Grid>
          </Card>
        </div>
        <Card className="space-y-5">
          <div className="space-y-1">
            <CardTitle>{C.policies}</CardTitle>
            <p className="text-xs text-ink-500">{C.policiesHint}</p>
          </div>
          {POLICY_KEYS.map((k) => {
            const p = c.policies[k];
            const builtIn = k === 'privacy' || k === 'terms';
            return (
              <div
                key={k}
                className="space-y-1.5 border-t border-ink-100 pt-4 first-of-type:border-0"
              >
                <Area
                  name={`policies.${k}`}
                  label={C.policyTitles[k]}
                  defaultValue={p.body}
                  rows={p.body ? 12 : 4}
                  hint={
                    p.body
                      ? p.updated
                        ? format(C.lastUpdated, { date: policyDate(p.updated) })
                        : undefined
                      : builtIn
                        ? C.draftFallback
                        : C.hiddenWhenEmpty
                  }
                />
                {(builtIn || p.body) && (
                  <Link
                    href={POLICY_PATH[k] as Route}
                    target="_blank"
                    className="inline-block text-xs font-semibold text-brand-700 hover:underline"
                  >
                    {C.view}
                  </Link>
                )}
              </div>
            );
          })}
        </Card>
      </AdminForm>
    </div>
  );
}
