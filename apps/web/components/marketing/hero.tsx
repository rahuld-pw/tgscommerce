import Link from 'next/link';
import type { Route } from 'next';
import type { HeroSlide, ProductCard, SponsoredCard } from '@gk/core';
import { format, t } from '@/lib/i18n';
import { offerEndsText } from '@/lib/pricing-format';
import { storage } from '@/server/services';
import { placeholderEmoji, productHref } from '../catalog/product-card';
import { Price } from '../catalog/price';
import { ProductImage } from '../catalog/product-image';
import { ArrowRightIcon, SparkIcon } from '../icons';
import { AutoScrollList } from './auto-scroll-list';
import { HeroSlider } from './hero-slider';

const m = () => t.marketing.shop;

function Thumb({ card, size }: { card: ProductCard; size: string }) {
  const url = card.imageKey ? storage().publicUrl(card.imageKey) : null;
  return (
    <span
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-xl bg-gradient-to-br from-accent-50 via-white to-accent-100 ${size}`}
    >
      {url ? (
        <ProductImage src={url} alt="" sizes="160px" />
      ) : (
        <span aria-hidden className="text-3xl">
          {placeholderEmoji(card)}
        </span>
      )}
    </span>
  );
}

function Slide({ slide, first, now }: { slide: HeroSlide; first: boolean; now: Date }) {
  const img = slide.imageKey ? storage().publicUrl(slide.imageKey) : null;
  const ends = slide.offer?.endsAt ? offerEndsText(slide.offer.endsAt.toISOString(), now) : null;
  return (
    <div
      className={`gk-theme-${slide.theme} relative flex min-h-[19rem] items-center overflow-hidden px-6 py-10 text-white sm:min-h-[22rem] sm:px-12`}
      data-testid="hero-slide"
    >
      {img && (
        <>
          <ProductImage
            src={img}
            alt=""
            sizes="(min-width: 1024px) 800px, 100vw"
            priority={first}
          />
          <span
            aria-hidden="true"
            className="absolute inset-0 bg-gradient-to-r from-black/70 via-black/40 to-transparent"
          />
        </>
      )}
      {!img && (
        <>
          <span
            aria-hidden="true"
            className="absolute -top-20 -right-16 size-72 rounded-full bg-white/15 blur-2xl"
          />
          <span
            aria-hidden="true"
            className="absolute -bottom-24 left-1/3 size-72 rounded-full bg-black/10 blur-3xl"
          />
        </>
      )}
      <div className="relative grid w-full items-center gap-8 md:grid-cols-[1.4fr_1fr]">
        <div className="max-w-xl space-y-4">
          {slide.badge && (
            <span className="inline-flex items-center gap-1.5 rounded-full bg-white/20 px-3 py-1 text-xs font-bold tracking-wide uppercase ring-1 ring-white/30 backdrop-blur">
              <SparkIcon className="size-3.5" />
              {slide.badge}
            </span>
          )}
          <h2 className="font-display text-3xl leading-tight font-extrabold drop-shadow-sm sm:text-[2.6rem]">
            {slide.title}
          </h2>
          {slide.subtitle && <p className="text-base text-white/90 sm:text-lg">{slide.subtitle}</p>}
          {slide.offer && (
            <p className="inline-flex flex-wrap items-center gap-2" data-testid="hero-offer">
              <span className="rounded-lg bg-white px-2.5 py-1 text-sm font-extrabold text-ink-900 shadow-sm">
                {slide.offer.label}
              </span>
              {ends && <span className="text-sm font-semibold text-white/90">{ends}</span>}
            </p>
          )}
          <div className="pt-1">
            <Link
              href={slide.link as Route}
              className="inline-flex h-12 items-center gap-2 rounded-full bg-white px-6 text-base font-bold text-ink-900 shadow-md transition hover:-translate-y-0.5 hover:shadow-lg"
            >
              {slide.ctaLabel ?? m().shopNow}
              <ArrowRightIcon className="size-4" />
            </Link>
          </div>
          {slide.product && (
            // Phones: the slide's product as a compact strip (the large card needs md+).
            <Link
              href={productHref(slide.product)}
              className="flex max-w-sm items-center gap-3 rounded-2xl bg-white/95 p-2 pr-3 text-ink-900 shadow-lg ring-1 ring-black/5 md:hidden"
              data-testid="hero-product-compact"
            >
              <Thumb card={slide.product} size="size-14 shrink-0" />
              <span className="min-w-0 flex-1">
                <span className="line-clamp-1 text-sm font-semibold">{slide.product.name}</span>
                <Price
                  pricePaise={slide.product.pricePaise}
                  mrpPaise={slide.product.mrpPaise}
                  offer={slide.product.offer}
                />
              </span>
              <ArrowRightIcon className="size-4 shrink-0 text-ink-500" />
            </Link>
          )}
        </div>
        {slide.product && (
          <Link
            href={productHref(slide.product)}
            className="hidden w-full max-w-[15rem] justify-self-center rounded-3xl bg-white p-3 text-ink-900 shadow-xl ring-1 ring-black/5 transition hover:-translate-y-1 md:block"
          >
            <Thumb card={slide.product} size="aspect-square w-full" />
            <p className="mt-3 line-clamp-2 px-1 text-sm font-semibold">{slide.product.name}</p>
            <div className="px-1 pt-1 pb-1">
              <Price
                pricePaise={slide.product.pricePaise}
                mrpPaise={slide.product.mrpPaise}
                offer={slide.product.offer}
              />
            </div>
          </Link>
        )}
      </div>
    </div>
  );
}

/**
 * Promoted products. Beside the slider on wide screens the list takes the slider's height and
 * moves through them by itself (`AutoScrollList`), so more products never make the hero taller.
 */
function SponsoredList({ items, beside }: { items: SponsoredCard[]; beside: boolean }) {
  return (
    <aside
      aria-labelledby="sponsored-title"
      data-testid="sponsored"
      className={`min-w-0 ${beside ? 'lg:relative' : ''}`}
    >
      <div className={beside ? 'lg:absolute lg:inset-0 lg:flex lg:flex-col' : ''}>
        <p
          id="sponsored-title"
          className="mb-2.5 flex items-center gap-2 text-xs font-bold tracking-[0.12em] text-ink-500 uppercase"
        >
          {m().sponsored}
        </p>
        <AutoScrollList
          className={`relative -mx-1 flex snap-x gap-3 overflow-x-auto px-1 pb-1 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden lg:mx-0 lg:flex-col lg:px-0 ${
            beside
              ? 'lg:min-h-0 lg:flex-1 lg:snap-y lg:overflow-x-hidden lg:overflow-y-auto lg:overscroll-contain lg:[scrollbar-width:none] lg:[&::-webkit-scrollbar]:hidden'
              : 'lg:overflow-visible'
          }`}
        >
          {items.map((c) => (
            <li key={c.id} className="w-[16.5rem] shrink-0 snap-start lg:w-auto">
              <Link
                href={productHref(c)}
                className="group flex h-full items-center gap-3 rounded-2xl border border-ink-300/70 bg-white p-2.5 shadow-[var(--shadow-card)] transition hover:border-brand-300 hover:shadow-[var(--shadow-lift)]"
                data-testid="sponsored-card"
              >
                <Thumb card={c} size="size-[4.5rem]" />
                <span className="min-w-0 flex-1 space-y-0.5">
                  <span className="block text-[10px] font-bold tracking-wider text-ink-500 uppercase">
                    {c.sponsor ? format(m().sponsoredBy, { name: c.sponsor }) : m().sponsored}
                  </span>
                  <span className="line-clamp-2 text-sm leading-snug font-semibold text-ink-900 group-hover:text-brand-700">
                    {c.name}
                  </span>
                  <Price pricePaise={c.pricePaise} mrpPaise={c.mrpPaise} offer={c.offer} />
                </span>
              </Link>
            </li>
          ))}
        </AutoScrollList>
      </div>
    </aside>
  );
}

/** Home-page marketing band: offer slider with sponsored products beside it (below on phones). */
export function MarketingHero({
  slides,
  sponsored,
}: {
  slides: HeroSlide[];
  sponsored: SponsoredCard[];
}) {
  if (slides.length === 0 && sponsored.length === 0) return null;
  const now = new Date();
  const s = m();
  return (
    <div
      className={`grid grid-cols-1 gap-5 ${slides.length && sponsored.length ? 'lg:grid-cols-[minmax(0,1fr)_19rem]' : ''}`}
    >
      {slides.length > 0 && (
        <HeroSlider
          labels={{
            previous: s.previousSlide,
            next: s.nextSlide,
            goTo: s.goToSlide,
            pause: s.pause,
            play: s.play,
            label: t.marketing.slides,
          }}
        >
          {slides.map((x, i) => (
            <Slide key={x.id} slide={x} first={i === 0} now={now} />
          ))}
        </HeroSlider>
      )}
      {sponsored.length > 0 && <SponsoredList items={sponsored} beside={slides.length > 0} />}
    </div>
  );
}
