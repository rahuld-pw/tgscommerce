import { type Database, sql } from '@gk/db';

/** What we pre-fill in the payment provider's form, so it does not ask the shopper again. */
export interface PayerContact {
  name: string | null;
  /** +91XXXXXXXXXX, or null when we have no phone for the shopper. */
  phone: string | null;
  email: string | null;
}

/** "+91 98450 12345", "09845012345", "9845012345" → "+919845012345"; anything else → null. */
export function e164India(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const d = raw.replace(/\D/g, '');
  const ten =
    d.length === 12 && d.startsWith('91')
      ? d.slice(2)
      : d.length === 11 && d.startsWith('0')
        ? d.slice(1)
        : d;
  return /^[6-9]\d{9}$/.test(ten) ? `+91${ten}` : null;
}

/**
 * The shopper's name, phone and email for the payment form. Customers who sign in by email
 * have no phone on their profile, so the phone falls back to the order's delivery address,
 * then to their default (or newest) saved address.
 */
export async function payerContact(
  db: Database,
  userId: string,
  addressPhone?: string | null,
): Promise<PayerContact> {
  const [r] = (await db.execute(sql`
    select p.full_name, p.phone, p.email::text as email,
           (select a.phone from addresses a where a.user_id = p.id
             order by a.is_default desc, a.created_at desc limit 1) as address_phone
      from profiles p where p.id = ${userId}`)) as unknown as {
    full_name: string | null;
    phone: string | null;
    email: string | null;
    address_phone: string | null;
  }[];
  return {
    name: r?.full_name ?? null,
    phone: e164India(r?.phone) ?? e164India(addressPhone) ?? e164India(r?.address_phone),
    email: r?.email ?? null,
  };
}
