import 'server-only';
import { t } from '@/lib/i18n';

/**
 * Business details shown in the footer, privacy policy and terms (Consumer Protection
 * (E-Commerce) Rules 2020 ask for the seller's name, address and grievance officer). Plain
 * display strings from env; unset values show a "to be confirmed" placeholder (D-102).
 */
export function legalDetails() {
  const v = (name: string) => process.env[name]?.trim() || t.legal.missing;
  return {
    entity: v('LEGAL_ENTITY_NAME'),
    address: v('LEGAL_ADDRESS'),
    city: v('LEGAL_CITY'),
    email: v('SUPPORT_EMAIL'),
    phone: v('SUPPORT_PHONE'),
    grievanceName: v('GRIEVANCE_OFFICER_NAME'),
  };
}
