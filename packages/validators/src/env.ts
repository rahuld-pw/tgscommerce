import { z } from 'zod';

const bool = z
  .enum(['true', 'false', '1', '0'])
  .optional()
  .transform((v) => v === 'true' || v === '1');

/**
 * Server-side environment. Parsed once at startup; a missing or malformed variable fails fast
 * with a list of every problem. See .env.example for documentation of each variable.
 */
export const serverEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    APP_URL: z.url().default('http://localhost:3000'),
    DATABASE_URL: z.string().min(1),
    DATABASE_URL_DIRECT: z.string().optional(),
    DATABASE_POOL_MAX: z.coerce.number().int().positive().default(10),
    AUTH_PROVIDER: z.enum(['app', 'supabase', 'fake']).default('fake'),
    /** How customers log in: phone OTP, email OTP or either (staff can always use email). */
    CUSTOMER_LOGIN: z.enum(['phone', 'email', 'both']).default('both'),
    /** Optional key for provider keys saved in admin; derived from CODE_PEPPER when unset. */
    SETTINGS_ENCRYPTION_KEY: z.string().min(32).optional(),
    SUPABASE_URL: z.url().optional(),
    SUPABASE_ANON_KEY: z.string().optional(),
    SUPABASE_SERVICE_ROLE_KEY: z.string().optional(),
    SUPABASE_JWT_SECRET: z.string().optional(),
    SESSION_SECRET: z.string().min(32),
    CODE_PEPPER: z.string().min(32),
    CRON_SECRET: z.string().min(16),
    LOG_LEVEL: z.string().optional(),
    FAKE_AUTH_ALLOW_IN_PRODUCTION: bool,
    GEO_PROVIDER: z.enum(['none', 'nominatim', 'google']).default('none'),
    GOOGLE_MAPS_API_KEY: z.string().optional(),
    NOMINATIM_URL: z.url().optional(),
    STORAGE_PROVIDER: z.enum(['local', 'supabase']).default('local'),
    STORAGE_LOCAL_DIR: z.string().default('.storage'),
    STORAGE_BUCKET: z.string().default('catalog'),
    STORAGE_PRIVATE_BUCKET: z.string().default('private'),
    PAYMENTS_PROVIDER: z.enum(['razorpay', 'fake']).default('fake'),
    RAZORPAY_KEY_ID: z.string().optional(),
    RAZORPAY_KEY_SECRET: z.string().optional(),
    RAZORPAY_WEBHOOK_SECRET: z.string().optional(),
    SHIPPING_PROVIDERS: z
      .string()
      .regex(
        /^\s*(fake|shiprocket|delhivery|manual)(\s*,\s*(fake|shiprocket|delhivery|manual))*\s*$/,
      )
      .default('fake'),
    SHIPROCKET_EMAIL: z.string().optional(),
    SHIPROCKET_PASSWORD: z.string().optional(),
    SHIPROCKET_WEBHOOK_TOKEN: z.string().optional(),
    SHIPROCKET_BASE_URL: z.url().optional(),
    DELHIVERY_API_TOKEN: z.string().optional(),
    DELHIVERY_WEBHOOK_TOKEN: z.string().optional(),
    DELHIVERY_BASE_URL: z.url().optional(),
    NOTIFY_SMS: z.enum(['fake', 'msg91', 'none']).default('fake'),
    NOTIFY_WHATSAPP: z.enum(['fake', 'msg91', 'none']).default('none'),
    NOTIFY_EMAIL: z.enum(['fake', 'resend', 'smtp', 'none']).default('fake'),
    NOTIFY_PUSH: z.enum(['fake', 'expo', 'none']).default('fake'),
    MSG91_AUTH_KEY: z.string().optional(),
    MSG91_WHATSAPP_NUMBER: z.string().optional(),
    /** MSG91 flow id wrapping the DLT-approved login-code SMS (variable ##otp##). */
    MSG91_OTP_TEMPLATE_ID: z.string().optional(),
    RESEND_API_KEY: z.string().optional(),
    SMTP_URL: z.string().optional(),
    EMAIL_FROM: z.string().optional(),
    EXPO_ACCESS_TOKEN: z.string().optional(),
    /** Web Push for browsers and the PWA: on when both keys are set (D-107). */
    WEB_PUSH_VAPID_PUBLIC_KEY: z.string().optional(),
    WEB_PUSH_VAPID_PRIVATE_KEY: z.string().optional(),
    WEB_PUSH_SUBJECT: z.string().optional(),
    FAKE_OTP_CODE: z
      .string()
      .regex(/^\d{6}$/)
      .optional(),
  })
  .superRefine((env, ctx) => {
    if (env.AUTH_PROVIDER === 'supabase') {
      for (const key of [
        'SUPABASE_URL',
        'SUPABASE_ANON_KEY',
        'SUPABASE_SERVICE_ROLE_KEY',
      ] as const) {
        if (!env[key])
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'required when AUTH_PROVIDER=supabase',
          });
      }
    }
    if (env.GEO_PROVIDER === 'google' && !env.GOOGLE_MAPS_API_KEY)
      ctx.addIssue({
        code: 'custom',
        path: ['GOOGLE_MAPS_API_KEY'],
        message: 'required when GEO_PROVIDER=google',
      });
    if (
      env.STORAGE_PROVIDER === 'supabase' &&
      (!env.SUPABASE_URL || !env.SUPABASE_SERVICE_ROLE_KEY)
    )
      ctx.addIssue({
        code: 'custom',
        path: ['STORAGE_PROVIDER'],
        message: 'supabase storage needs SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY',
      });
    if (env.PAYMENTS_PROVIDER === 'razorpay') {
      for (const key of [
        'RAZORPAY_KEY_ID',
        'RAZORPAY_KEY_SECRET',
        'RAZORPAY_WEBHOOK_SECRET',
      ] as const) {
        if (!env[key])
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'required when PAYMENTS_PROVIDER=razorpay',
          });
      }
    }
    const notifyNeeds: [boolean, string, readonly (keyof typeof env)[]][] = [
      [env.NOTIFY_SMS === 'msg91', 'NOTIFY_SMS=msg91', ['MSG91_AUTH_KEY']],
      [
        env.NOTIFY_WHATSAPP === 'msg91',
        'NOTIFY_WHATSAPP=msg91',
        ['MSG91_AUTH_KEY', 'MSG91_WHATSAPP_NUMBER'],
      ],
      [env.NOTIFY_EMAIL === 'resend', 'NOTIFY_EMAIL=resend', ['RESEND_API_KEY', 'EMAIL_FROM']],
      [env.NOTIFY_EMAIL === 'smtp', 'NOTIFY_EMAIL=smtp', ['SMTP_URL', 'EMAIL_FROM']],
    ];
    for (const [on, label, keys] of notifyNeeds)
      if (on)
        for (const key of keys)
          if (!env[key])
            ctx.addIssue({ code: 'custom', path: [key], message: `required when ${label}` });
    if (env.NODE_ENV === 'production' && !env.FAKE_AUTH_ALLOW_IN_PRODUCTION)
      for (const key of ['NOTIFY_SMS', 'NOTIFY_WHATSAPP', 'NOTIFY_EMAIL', 'NOTIFY_PUSH'] as const)
        if (env[key] === 'fake')
          ctx.addIssue({
            code: 'custom',
            path: [key],
            message: 'fake notifications are not allowed in production',
          });
    const couriers = env.SHIPPING_PROVIDERS.split(',').map((x) => x.trim());
    const need: [string, readonly (keyof typeof env)[]][] = [
      ['shiprocket', ['SHIPROCKET_EMAIL', 'SHIPROCKET_PASSWORD', 'SHIPROCKET_WEBHOOK_TOKEN']],
      ['delhivery', ['DELHIVERY_API_TOKEN', 'DELHIVERY_WEBHOOK_TOKEN']],
    ];
    for (const [name, keys] of need)
      if (couriers.includes(name))
        for (const key of keys)
          if (!env[key])
            ctx.addIssue({
              code: 'custom',
              path: [key],
              message: `required when SHIPPING_PROVIDERS includes ${name}`,
            });
    if (
      env.NODE_ENV === 'production' &&
      couriers.includes('fake') &&
      !env.FAKE_AUTH_ALLOW_IN_PRODUCTION
    )
      ctx.addIssue({
        code: 'custom',
        path: ['SHIPPING_PROVIDERS'],
        message: 'the fake courier is not allowed in production',
      });
    if (
      env.NODE_ENV === 'production' &&
      env.PAYMENTS_PROVIDER === 'fake' &&
      !env.FAKE_AUTH_ALLOW_IN_PRODUCTION
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['PAYMENTS_PROVIDER'],
        message: 'fake payments are not allowed in production',
      });
    }
    if (env.FAKE_OTP_CODE && env.NODE_ENV === 'production' && !env.FAKE_AUTH_ALLOW_IN_PRODUCTION) {
      ctx.addIssue({
        code: 'custom',
        path: ['FAKE_OTP_CODE'],
        message: 'must not be set in production',
      });
    }
    if (
      env.NODE_ENV === 'production' &&
      env.AUTH_PROVIDER === 'fake' &&
      !env.FAKE_AUTH_ALLOW_IN_PRODUCTION
    ) {
      ctx.addIssue({
        code: 'custom',
        path: ['AUTH_PROVIDER'],
        message: 'fake auth is not allowed in production',
      });
    }
  });

export type ServerEnv = z.infer<typeof serverEnvSchema>;

export function parseServerEnv(
  source: Record<string, string | undefined> = process.env,
): ServerEnv {
  // Treat empty strings (e.g. `SUPABASE_URL=` in .env) as unset.
  const cleaned = Object.fromEntries(
    Object.entries(source).filter(([, v]) => v !== undefined && v !== ''),
  );
  const result = serverEnvSchema.safeParse(cleaned);
  if (!result.success) {
    const lines = result.error.issues.map((i) => `  - ${i.path.join('.')}: ${i.message}`);
    throw new Error(`Invalid environment:\n${lines.join('\n')}`);
  }
  return result.data;
}
