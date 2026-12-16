import { en } from './messages/en';
import { hi } from './messages/hi';
import type { Messages } from './types';

export type { Messages };
export const SUPPORTED_LOCALES = ['en'] as const;
export const ALL_LOCALES = ['en', 'hi'] as const;
export type Locale = (typeof ALL_LOCALES)[number];
export const DEFAULT_LOCALE: Locale = 'en';

const catalogs: Record<Locale, Messages> = { en, hi };

export function getMessages(locale: string | undefined): Messages {
  return (SUPPORTED_LOCALES as readonly string[]).includes(locale ?? '')
    ? catalogs[locale as Locale]
    : catalogs[DEFAULT_LOCALE];
}

/** Replace `{name}` placeholders. Unknown placeholders are left as is. */
export function format(template: string, values: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (m, k: string) => (k in values ? String(values[k]) : m));
}
export * from './notifications';
export type { LegalSection } from './messages/en-legal';
