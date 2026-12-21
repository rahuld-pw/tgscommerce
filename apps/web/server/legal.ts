import 'server-only';
import { getSiteContent, TtlCache } from '@gk/core';
import type { SiteContent } from '@gk/validators';
import { t } from '@/lib/i18n';
import { db } from './db';

/**
 * Site content (footer, contact, business details, policies) is edited at /admin/content and
 * cached in-process for 30 s; saves clear this instance's copy (D-113).
 */
const cache = new TtlCache<'site', Promise<SiteContent>>(30_000, 1);

export function siteContentChanged() {
  cache.clear();
}

export function siteContent(): Promise<SiteContent> {
  let hit = cache.get('site');
  if (!hit) {
    hit = getSiteContent(db());
    hit.catch(() => cache.delete('site'));
    cache.set('site', hit);
  }
  return hit;
}

/**
 * Business details shown in the footer, privacy policy and terms (Consumer Protection
 * (E-Commerce) Rules 2020 ask for the seller's name, address and grievance officer). Admin
 * content wins, then env (`LEGAL_*`, `SUPPORT_*`), then a "to be confirmed" placeholder (D-102).
 */
export async function legalDetails() {
  const c = await siteContent();
  const v = (saved: string, envName: string) =>
    saved.trim() || process.env[envName]?.trim() || t.legal.missing;
  return {
    entity: v(c.business.entity, 'LEGAL_ENTITY_NAME'),
    address: v(c.business.address, 'LEGAL_ADDRESS'),
    city: v(c.business.city, 'LEGAL_CITY'),
    email: v(c.contact.email, 'SUPPORT_EMAIL'),
    phone: v(c.contact.phone, 'SUPPORT_PHONE'),
    grievanceName: v(c.business.grievanceName, 'GRIEVANCE_OFFICER_NAME'),
  };
}
