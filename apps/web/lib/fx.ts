'use client';

/** Small motion helpers for the shop (D-187). All of them do nothing under reduced motion. */

const reduced = () =>
  typeof window === 'undefined' || window.matchMedia('(prefers-reduced-motion: reduce)').matches;

/** The cart button the shopper can see: the header pill on wide screens, the tab bar on phones. */
function cartTarget(): HTMLElement | null {
  for (const el of document.querySelectorAll<HTMLElement>('[data-cart-target]')) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.height > 0) return el;
  }
  return null;
}

/**
 * Fly a copy of the product picture (or a dot) from `from` into the cart button, then give the
 * button a small bounce. Called after the server confirmed the add.
 */
let nextSource: Element | null = null;
/** The next `flyToCart` starts here instead (the sticky bar presses a form far up the page). */
export function setFlySource(el: Element | null) {
  nextSource = el;
}

export function flyToCart(start: Element | null | undefined) {
  const from = nextSource ?? start;
  nextSource = null;
  const target = cartTarget();
  if (!target) return;
  const bounce = () =>
    target.animate(
      [{ transform: 'scale(1)' }, { transform: 'scale(1.18)' }, { transform: 'scale(1)' }],
      { duration: 360, easing: 'cubic-bezier(.3,1.6,.5,1)' },
    );
  if (reduced() || !from) return void bounce();
  const card = from.closest('[data-fly-source]') ?? from;
  const pic = card.querySelector<HTMLElement>('[data-fly-image] img, [data-fly-image]');
  const a = (pic ?? from).getBoundingClientRect();
  const b = target.getBoundingClientRect();
  const size = 56;
  const ghost = document.createElement('div');
  ghost.setAttribute('aria-hidden', 'true');
  ghost.className = 'gk-fly';
  if (pic instanceof HTMLImageElement && pic.currentSrc) {
    const img = document.createElement('img');
    img.src = pic.currentSrc;
    img.alt = '';
    ghost.append(img);
  } else if (pic?.textContent?.trim()) {
    ghost.textContent = pic.textContent.trim().slice(0, 4);
  }
  Object.assign(ghost.style, {
    left: `${a.left + a.width / 2 - size / 2}px`,
    top: `${a.top + a.height / 2 - size / 2}px`,
    width: `${size}px`,
    height: `${size}px`,
  });
  document.body.append(ghost);
  const dx = b.left + b.width / 2 - (a.left + a.width / 2);
  const dy = b.top + b.height / 2 - (a.top + a.height / 2);
  const run = ghost.animate(
    [
      { transform: 'translate(0,0) scale(1)', opacity: 1 },
      {
        transform: `translate(${dx * 0.55}px, ${dy * 0.55 - 80}px) scale(0.8)`,
        opacity: 1,
        offset: 0.55,
      },
      { transform: `translate(${dx}px, ${dy}px) scale(0.2)`, opacity: 0.4 },
    ],
    { duration: 700, easing: 'cubic-bezier(.5,0,.3,1)' },
  );
  run.onfinish = () => {
    ghost.remove();
    bounce();
  };
}

/** A burst of confetti from an element (deal reveals, prizes). */
export function confetti(from: Element | null | undefined, pieces = 28) {
  if (reduced() || !from) return;
  const r = from.getBoundingClientRect();
  const colors = ['#f59e0b', '#ea580c', '#7c3aed', '#10b981', '#0ea5e9', '#f43f5e'];
  for (let i = 0; i < pieces; i++) {
    const p = document.createElement('span');
    p.setAttribute('aria-hidden', 'true');
    p.className = 'gk-confetti';
    p.style.left = `${r.left + r.width / 2}px`;
    p.style.top = `${r.top + r.height / 2}px`;
    p.style.background = colors[i % colors.length]!;
    document.body.append(p);
    const angle = (Math.PI * 2 * i) / pieces + Math.random() * 0.4;
    const dist = 90 + Math.random() * 120;
    const anim = p.animate(
      [
        { transform: 'translate(0,0) rotate(0)', opacity: 1 },
        {
          transform: `translate(${Math.cos(angle) * dist}px, ${Math.sin(angle) * dist + 140}px) rotate(${360 + Math.random() * 360}deg)`,
          opacity: 0,
        },
      ],
      { duration: 1100 + Math.random() * 500, easing: 'cubic-bezier(.2,.7,.4,1)' },
    );
    anim.onfinish = () => p.remove();
  }
}
