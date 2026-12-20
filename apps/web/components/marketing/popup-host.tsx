import { unstable_rethrow } from 'next/navigation';
import { formatInr } from '@gk/pricing';
import { t } from '@/lib/i18n';
import { currentUser } from '@/server/auth';
import { cachedPopups } from '@/server/marketing';
import { storage } from '@/server/services';
import { logger } from '@gk/logger';
import { placeholderEmoji, productHref } from '../catalog/product-card';
import { MarketingPopup, type PopupData } from './popup';

/** Loads the pop-ups this visitor may see; the client decides when (and whether) to show one. */
export async function PopupHost() {
  let popups: Awaited<ReturnType<typeof cachedPopups>>;
  try {
    const user = await currentUser();
    popups = await cachedPopups(Boolean(user));
  } catch (err) {
    // Let Next.js's own signals (dynamic rendering, redirects) through; marketing must never
    // break a page otherwise.
    unstable_rethrow(err);
    logger.warn({ err }, 'popups unavailable');
    return null;
  }
  if (popups.length === 0) return null;
  const s = storage();
  const data: PopupData[] = popups.map((p) => ({
    id: p.id,
    version: p.version,
    title: p.title,
    body: p.body,
    imageUrl: p.imageKey ? s.publicUrl(p.imageKey) : null,
    ctaLabel: p.ctaLabel,
    link: p.link,
    couponCode: p.couponCode,
    theme: p.theme,
    trigger: p.trigger,
    delaySeconds: p.delaySeconds,
    frequency: p.frequency,
    pages: p.pages,
    product: p.product
      ? {
          name: p.product.name,
          href: productHref(p.product),
          imageUrl: p.product.imageKey ? s.publicUrl(p.product.imageKey) : null,
          emoji: placeholderEmoji(p.product),
          price: formatInr(p.product.offer?.pricePaise ?? p.product.pricePaise),
          mrp:
            p.product.mrpPaise > (p.product.offer?.pricePaise ?? p.product.pricePaise)
              ? formatInr(p.product.mrpPaise)
              : null,
        }
      : null,
  }));
  return <MarketingPopup popups={data} labels={t.marketing.shop} />;
}
