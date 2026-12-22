import { z } from 'zod';

const line = (max = 200) => z.string().trim().max(max).default('');
const text = (max = 20_000) =>
  z
    .string()
    .trim()
    .max(max)
    .transform((v) => v.replace(/\r\n/g, '\n'))
    .default('');

/** Policies admins can write. Privacy and terms fall back to the built-in drafts when empty. */
export const POLICY_KEYS = ['privacy', 'terms', 'shipping', 'returns'] as const;
export type PolicyKey = (typeof POLICY_KEYS)[number];

export const policyContentSchema = z.object({
  /** Plain text: blank lines separate paragraphs, lines starting with "## " are headings. */
  body: text(),
  /** IST date (YYYY-MM-DD) of the last change to `body`; set by the server. */
  updated: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .or(z.literal(''))
    .default(''),
});

/**
 * Footer text, contact details, business details and policy pages, edited at /admin/content
 * and stored in `settings` under `site_content` (D-113). Empty values fall back to env.
 */
export const siteContentSchema = z.object({
  footerBlurb: line(300),
  contact: z
    .object({
      email: z.union([z.email().trim().toLowerCase(), z.literal('')]).default(''),
      phone: line(40),
      whatsapp: line(40),
      address: line(300),
      hours: line(120),
    })
    .prefault({}),
  business: z
    .object({
      entity: line(),
      address: line(300),
      city: line(80),
      gstin: z
        .string()
        .trim()
        .toUpperCase()
        .regex(/^(\d{2}[A-Z0-9]{13})?$/, { message: 'invalid_gstin' })
        .default(''),
      grievanceName: line(),
      grievanceEmail: z.union([z.email().trim().toLowerCase(), z.literal('')]).default(''),
    })
    .prefault({}),
  policies: z
    .object(
      Object.fromEntries(POLICY_KEYS.map((k) => [k, policyContentSchema.prefault({})])) as {
        [K in PolicyKey]: z.ZodPrefault<typeof policyContentSchema>;
      },
    )
    .prefault({}),
});

export type SiteContent = z.infer<typeof siteContentSchema>;
export type SiteContentInput = z.input<typeof siteContentSchema>;

/** Logo formats admins may upload (no SVG: it can carry script). */
export const LOGO_TYPES = ['image/png', 'image/jpeg', 'image/webp'] as const;
export type LogoType = (typeof LOGO_TYPES)[number];
/** Logos are kept in the database (D-122), so they stay small. */
export const MAX_LOGO_BYTES = 256 * 1024;

/** Favicon formats (D-137): PNG or ICO, small, kept in the database like the logo. */
export const FAVICON_TYPES = ['image/png', 'image/x-icon'] as const;
export type FaviconType = (typeof FAVICON_TYPES)[number];
export const MAX_FAVICON_BYTES = 64 * 1024;

const verification = z
  .string()
  .trim()
  .max(100)
  .regex(/^[A-Za-z0-9_-]*$/)
  .default('');

/** Search engine settings (D-137), saved with the brand. Empty values use the defaults. */
export const siteSeoSchema = z.object({
  /** Default meta description; empty uses the built-in tagline. */
  description: z.string().trim().max(300).default(''),
  /** Comma-separated keywords. */
  keywords: z.string().trim().max(300).default(''),
  /** Search Console / Bing Webmaster verification tokens (the content of the meta tag). */
  googleVerification: verification,
  bingVerification: verification,
  /** Off for staging copies: robots.txt disallows everything and pages say noindex. */
  allowIndexing: z.boolean().default(true),
});
export type SiteSeo = z.infer<typeof siteSeoSchema>;

/**
 * Shop name and logo, edited at /admin/content and stored in `settings` under `site_brand`
 * (D-122). An empty name falls back to the built-in one; no logo shows the default mark.
 */
export const siteBrandSchema = z.object({
  shopName: line(60),
  /** Show the name next to the logo (turn off when the logo already holds the name). */
  showName: z.boolean().default(true),
  logo: z
    .object({
      type: z.enum(LOGO_TYPES),
      /** Base64 of the image bytes. */
      data: z.string().max(Math.ceil((MAX_LOGO_BYTES * 4) / 3) + 4),
      /** Content hash, used in the logo URL so browsers can cache it for good. */
      version: z.string().regex(/^[a-f0-9]{8,64}$/),
    })
    .nullable()
    .default(null),
  favicon: z
    .object({
      type: z.enum(FAVICON_TYPES),
      data: z.string().max(Math.ceil((MAX_FAVICON_BYTES * 4) / 3) + 4),
      version: z.string().regex(/^[a-f0-9]{8,64}$/),
    })
    .nullable()
    .default(null),
  seo: siteSeoSchema.prefault({}),
});

export type SiteBrand = z.infer<typeof siteBrandSchema>;
