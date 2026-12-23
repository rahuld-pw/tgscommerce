import { randomBytes } from 'node:crypto';
import { format, getMessages } from '@gk/i18n';
import { formatInr } from '@gk/pricing';
import { type Executor, schema, sql } from '@gk/db';
import { gradeLabel } from '@gk/validators';
import { notFound } from '../errors';
import { type BooklistDetail, booklistDetail } from './booklists';
import { ensureReferralCode, REFERRAL_CODE_RE } from './loyalty';

/**
 * Share a class list on WhatsApp (DECISIONS D-169). Each published list gets a short code; the
 * link `/l/<code>` (plus `?r=<invite code>` when a signed-in parent shares it) opens the list
 * with a one-tap "add everything to my cart". The message lists the required items and today's
 * total, so a class group can see what is in it before tapping.
 */
export const SHARE_CODE_RE = /^[A-Z2-9]{7}$/;
const CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
/** Lines spelled out in the message; the rest are counted. */
export const SHARE_MAX_LINES = 12;

export interface BooklistShare {
  code: string;
  url: string;
  text: string;
}

const newCode = () => Array.from(randomBytes(7), (x) => CHARS[x % CHARS.length]).join('');

/** The list's share code, made on first use. */
export async function ensureBooklistShareCode(db: Executor, booklistId: string): Promise<string> {
  const current = async () => {
    const rows = (await db.execute(sql`
      select share_code from ${schema.booklists} where id = ${booklistId}`)) as unknown as {
      share_code: string | null;
    }[];
    if (!rows.length) throw notFound('booklist');
    return rows[0]!.share_code;
  };
  const have = await current();
  if (have) return have;
  for (let i = 0; i < 5; i++) {
    const code = newCode();
    const rows = (await db.execute(sql`
      update ${schema.booklists} set share_code = ${code}
       where id = ${booklistId} and share_code is null
         and not exists (select 1 from ${schema.booklists} x where x.share_code = ${code})
       returning share_code`)) as unknown as { share_code: string }[];
    if (rows[0]) return rows[0].share_code;
    const again = await current();
    if (again) return again;
  }
  throw new Error('could not make a share code');
}

/** The WhatsApp message for a list (pure). */
export function shareMessage(
  b: Pick<
    BooklistDetail,
    'title' | 'schoolName' | 'academicYear' | 'grade' | 'lines' | 'requiredTotalPaise'
  >,
  opts: { link: string; shop: string },
): string {
  const M = getMessages('en').growth.booklists.shareMsg;
  const required = b.lines.filter((l) => !l.optional);
  const optional = b.lines.length - required.length;
  const shown = required.slice(0, SHARE_MAX_LINES);
  const out = [
    format(M.heading, { title: b.title, school: b.schoolName, year: b.academicYear }),
    format(M.intro, { grade: gradeLabel(b.grade), shop: opts.shop }),
    ...shown.map((l) =>
      format(M.line, {
        name:
          l.title && l.title !== l.productName ? `${l.productName} (${l.title})` : l.productName,
        qty: l.quantity,
      }),
    ),
  ];
  if (required.length > shown.length)
    out.push(format(M.more, { n: required.length - shown.length }));
  if (optional > 0) out.push(format(M.optional, { n: optional }));
  out.push('', format(M.total, { amount: formatInr(b.requiredTotalPaise) }));
  out.push(format(M.cta, { link: opts.link }));
  return out.join('\n');
}

/**
 * Link and message for sharing a published list. With `userId` the link carries the parent's
 * invite code, so friends who sign up through it count as their referral (D-131).
 */
export async function booklistShare(
  db: Executor,
  booklistId: string,
  opts: { appUrl: string; shop: string; userId?: string | null; now?: Date },
): Promise<BooklistShare> {
  if (!UUID.test(booklistId)) throw notFound('booklist');
  const b = await booklistDetail(db, booklistId, { now: opts.now });
  if (!b) throw notFound('booklist');
  const code = await ensureBooklistShareCode(db, b.id);
  const invite = opts.userId ? await ensureReferralCode(db, opts.userId) : null;
  const url = `${opts.appUrl.replace(/\/+$/, '')}/l/${code}${invite ? `?r=${invite}` : ''}`;
  return { code, url, text: shareMessage(b, { link: url, shop: opts.shop }) };
}

/** Link previews (WhatsApp, Facebook, Telegram, Slack…) fetch the page; don't count them. */
export function isLinkPreview(userAgent: string | null): boolean {
  return (
    !!userAgent &&
    /whatsapp|facebookexternalhit|telegrambot|slackbot|twitterbot|discordbot|linkedinbot|bot\b|crawler|spider/i.test(
      userAgent,
    )
  );
}

/** Resolve `/l/<code>` to a published list; counts the open unless `count` is false. */
export async function openBooklistShare(
  db: Executor,
  code: string,
  opts: { count?: boolean } = {},
): Promise<string | null> {
  const c = code.toUpperCase();
  if (!SHARE_CODE_RE.test(c)) return null;
  const rows = (await db.execute(
    opts.count === false
      ? sql`select id from ${schema.booklists} where share_code = ${c} and status = 'published'`
      : sql`update ${schema.booklists} set share_opens = share_opens + 1
             where share_code = ${c} and status = 'published' returning id`,
  )) as unknown as { id: string }[];
  return rows[0]?.id ?? null;
}

/** Is this a well-formed invite code (for the `r` parameter)? */
export const validInvite = (r: string | null): r is string =>
  !!r && REFERRAL_CODE_RE.test(r.toUpperCase());

export interface ListShareLink extends BooklistShare {
  booklistId: string;
  title: string;
  grade: number;
  academicYear: string;
  opens: number;
}

/**
 * Share links for published lists (partner panel, admin): one school, or all when `schoolId`
 * is null. Links carry no invite code, since a school or the shop shares them.
 */
export async function listShareLinks(
  db: Executor,
  opts: { schoolId: string | null; appUrl: string; shop: string; now?: Date },
): Promise<ListShareLink[]> {
  const rows = (await db.execute(sql`
    select id from ${schema.booklists}
     where status = 'published'
       and ${opts.schoolId ? sql`school_id = ${opts.schoolId}` : sql`true`}
     order by grade, title`)) as unknown as { id: string }[];
  const out: ListShareLink[] = [];
  for (const { id } of rows) {
    const b = await booklistDetail(db, id, { now: opts.now });
    if (!b) continue;
    const code = await ensureBooklistShareCode(db, id);
    const url = `${opts.appUrl.replace(/\/+$/, '')}/l/${code}`;
    const [o] = (await db.execute(sql`
      select share_opens from ${schema.booklists} where id = ${id}`)) as unknown as {
      share_opens: number;
    }[];
    out.push({
      booklistId: id,
      title: b.title,
      grade: b.grade,
      academicYear: b.academicYear,
      opens: Number(o?.share_opens ?? 0),
      code,
      url,
      text: shareMessage(b, { link: url, shop: opts.shop }),
    });
  }
  return out;
}
