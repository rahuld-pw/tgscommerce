'use client';

import Link from 'next/link';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { useEffect, useId, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { formatInr } from '@/lib/catalog-format';
import { placeholderEmoji, productHref } from '@/components/catalog/product-card';
import { HistoryIcon, MicIcon, SearchIcon, SchoolIcon, FlameIcon } from '@/components/icons';
import { format, t } from '@/lib/i18n';
import type { SearchSuggestions } from '@gk/core';

const S = t.discover.search;
const RECENT_KEY = 'gk_recent_searches';
const noop = () => () => {};

type Suggest = Omit<SearchSuggestions, 'products'> & {
  products: (SearchSuggestions['products'][number] & { imageUrl: string | null })[];
};

function loadRecent(): string[] {
  try {
    const v = JSON.parse(localStorage.getItem(RECENT_KEY) ?? '[]') as unknown;
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string').slice(0, 6) : [];
  } catch {
    return [];
  }
}
export function rememberSearch(q: string) {
  const v = q.trim().toLowerCase();
  if (!v) return;
  try {
    localStorage.setItem(
      RECENT_KEY,
      JSON.stringify([v, ...loadRecent().filter((x) => x !== v)].slice(0, 6)),
    );
  } catch {
    // Private mode: nothing to remember.
  }
}

type SpeechCtor = new () => {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  start(): void;
  stop(): void;
  onresult: ((e: { results: ArrayLike<ArrayLike<{ transcript: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
};
const speech = (): SpeechCtor | null => {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    SpeechRecognition?: SpeechCtor;
    webkitSpeechRecognition?: SpeechCtor;
  };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

/**
 * The header search with instant suggestions (D-187): products with server prices, categories,
 * schools, recent and popular searches, keyboard navigation and voice search where the browser
 * has it. Without JavaScript it is the plain GET form to /search.
 */
export function SearchBox() {
  const router = useRouter();
  const id = useId();
  const listId = `${id}-list`;
  const [q, setQ] = useState('');
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<Suggest | null>(null);
  const [popular, setPopular] = useState<string[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [active, setActive] = useState(-1);
  const [listening, setListening] = useState(false);
  const [voiceMsg, setVoiceMsg] = useState<string | null>(null);
  const canVoice = useSyncExternalStore(
    noop,
    () => !!speech(),
    () => false,
  );
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const abort = useRef<AbortController | null>(null);

  // Close on outside click.
  useEffect(() => {
    const off = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', off);
    return () => document.removeEventListener('pointerdown', off);
  }, []);

  const fetchSuggest = (value: string) => {
    abort.current?.abort();
    const ctl = new AbortController();
    abort.current = ctl;
    return fetch(`/api/v1/search/suggest?q=${encodeURIComponent(value)}`, {
      signal: ctl.signal,
      credentials: 'same-origin',
    })
      .then((r) => (r.ok ? (r.json() as Promise<Suggest>) : null))
      .catch(() => null);
  };

  // Debounced suggestions while typing.
  useEffect(() => {
    if (!open) return;
    const value = q.trim();
    if (value.length < 2) return;
    const h = window.setTimeout(() => {
      void fetchSuggest(value).then((d) => {
        if (d) {
          setData(d);
          setActive(-1);
        }
      });
    }, 160);
    return () => window.clearTimeout(h);
  }, [q, open]);

  const onFocus = () => {
    setOpen(true);
    setRecent(loadRecent());
    if (!popular.length) void fetchSuggest('').then((d) => d && setPopular(d.popular));
  };

  const go = (href: string, remember?: string) => {
    if (remember) rememberSearch(remember);
    setOpen(false);
    input.current?.blur();
    router.push(href as Route);
  };
  const searchFor = (value: string) => go(`/search?q=${encodeURIComponent(value.trim())}`, value);

  const typed = q.trim().length >= 2;
  // Flat list of keyboard targets, in display order.
  const options = useMemo(() => {
    if (typed && data)
      return [
        ...data.products.map((p) => ({ key: `p-${p.id}`, href: productHref(p) as string })),
        ...data.categories.map((c) => ({ key: `c-${c.slug}`, href: `/c/${c.slug}` })),
        ...data.schools.map((s) => ({ key: `s-${s.slug}`, href: `/schools/${s.slug}` })),
        { key: 'all', href: `/search?q=${encodeURIComponent(q.trim())}` },
      ];
    return [...recent, ...popular.filter((p) => !recent.includes(p))].map((r) => ({
      key: `q-${r}`,
      href: `/search?q=${encodeURIComponent(r)}`,
    }));
  }, [typed, data, recent, popular, q]);

  const onKey = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      setOpen(false);
      return;
    }
    if (!open || !options.length) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const d = e.key === 'ArrowDown' ? 1 : -1;
      // -1 is the text box itself; wrap around the list.
      setActive((a) => ((a + 1 + d + options.length + 1) % (options.length + 1)) - 1);
    } else if (e.key === 'Enter' && active >= 0 && options[active]) {
      e.preventDefault();
      go(options[active]!.href, q.trim() || undefined);
    }
  };
  const isActive = (key: string) => options[active]?.key === key;
  const optCls = (key: string) =>
    `flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left text-sm transition-colors ${
      isActive(key) ? 'bg-brand-50 text-brand-800' : 'hover:bg-ink-100'
    }`;

  const voice = () => {
    const Ctor = speech();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = 'en-IN';
    rec.interimResults = false;
    rec.maxAlternatives = 1;
    setListening(true);
    setVoiceMsg(S.listening);
    setOpen(true);
    rec.onresult = (e) => {
      const said = e.results[0]?.[0]?.transcript?.trim();
      if (said) {
        setQ(said);
        searchFor(said);
      }
    };
    rec.onerror = () => setVoiceMsg(S.voiceFailed);
    rec.onend = () => {
      setListening(false);
      setVoiceMsg((m) => (m === S.listening ? null : m));
    };
    rec.start();
  };

  const showPanel = open && (typed ? !!data : recent.length + popular.length > 0 || !!voiceMsg);

  return (
    <div ref={box} className="relative">
      <form
        action="/search"
        method="get"
        role="search"
        onSubmit={(e) => {
          e.preventDefault();
          if (active >= 0 && options[active]) go(options[active]!.href, q.trim() || undefined);
          else if (q.trim()) searchFor(q);
          else go('/search');
        }}
      >
        <label htmlFor="site-search" className="sr-only">
          {t.catalog.search}
        </label>
        <div className="relative">
          <SearchIcon className="pointer-events-none absolute top-1/2 left-3.5 size-4 -translate-y-1/2 text-ink-500" />
          <input
            ref={input}
            id="site-search"
            name="q"
            type="search"
            autoComplete="off"
            value={q}
            onChange={(e) => {
              setQ(e.target.value);
              setOpen(true);
            }}
            onFocus={onFocus}
            onKeyDown={onKey}
            role="combobox"
            aria-expanded={showPanel}
            aria-controls={listId}
            aria-autocomplete="list"
            aria-activedescendant={
              active >= 0 && options[active] ? `${id}-${options[active]!.key}` : undefined
            }
            placeholder={t.catalog.searchPlaceholder}
            className={`h-11 w-full rounded-full border border-ink-300 bg-ink-100/60 pl-10 text-sm transition-colors placeholder:text-ink-500 hover:border-ink-500/50 focus:border-brand-500 focus:bg-white focus:ring-4 focus:ring-brand-100 focus:outline-none ${canVoice ? 'pr-32' : 'pr-24'}`}
          />
          {canVoice && (
            <button
              type="button"
              onClick={voice}
              aria-label={S.voice}
              className={`absolute top-1 right-[5.5rem] grid size-9 place-items-center rounded-full transition-colors ${
                listening
                  ? 'animate-pulse bg-rose-100 text-rose-600'
                  : 'text-ink-500 hover:bg-ink-100 hover:text-brand-700'
              }`}
              data-testid="voice-search"
            >
              <MicIcon className="size-[18px]" />
            </button>
          )}
          <button
            type="submit"
            className="absolute top-1 right-1 h-9 rounded-full bg-brand-600 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
          >
            {t.catalog.search}
          </button>
        </div>
      </form>

      {showPanel && (
        <div
          id={listId}
          role="listbox"
          aria-label={S.label}
          className="absolute inset-x-0 top-full z-50 mt-2 max-h-[70vh] animate-rise overflow-y-auto rounded-2xl border border-ink-300/60 bg-white p-2 shadow-[0_24px_60px_-20px_rgb(28_25_23/0.35)] md:min-w-[32rem]"
          data-testid="search-suggestions"
        >
          {voiceMsg && <p className="px-3 py-2 text-sm font-medium text-rose-700">{voiceMsg}</p>}
          {!typed && (
            <>
              {recent.length > 0 && (
                <Group
                  title={S.recent}
                  action={
                    <button
                      type="button"
                      className="text-xs font-semibold text-brand-700 hover:underline"
                      onClick={() => {
                        localStorage.removeItem(RECENT_KEY);
                        setRecent([]);
                      }}
                    >
                      {S.clearRecent}
                    </button>
                  }
                >
                  {recent.map((r) => (
                    <Opt
                      key={r}
                      id={`${id}-q-${r}`}
                      active={isActive(`q-${r}`)}
                      cls={optCls(`q-${r}`)}
                      onPick={() => searchFor(r)}
                    >
                      <HistoryIcon className="size-4 text-ink-500" />
                      {r}
                    </Opt>
                  ))}
                </Group>
              )}
              {popular.filter((p) => !recent.includes(p)).length > 0 && (
                <Group title={S.popular}>
                  <div className="flex flex-wrap gap-2 px-2 pb-1">
                    {popular
                      .filter((p) => !recent.includes(p))
                      .map((p) => (
                        <button
                          key={p}
                          type="button"
                          id={`${id}-q-${p}`}
                          role="option"
                          aria-selected={isActive(`q-${p}`)}
                          onClick={() => searchFor(p)}
                          className={`inline-flex items-center gap-1 rounded-full px-3 py-1.5 text-sm transition-colors ${
                            isActive(`q-${p}`)
                              ? 'bg-brand-600 text-white'
                              : 'bg-ink-100 text-ink-900 hover:bg-brand-100'
                          }`}
                        >
                          <FlameIcon className="size-3.5 text-brand-500" />
                          {p}
                        </button>
                      ))}
                  </div>
                </Group>
              )}
            </>
          )}
          {typed && data && (
            <>
              {data.products.length > 0 && (
                <Group title={S.products}>
                  {data.products.map((p) => (
                    <Opt
                      key={p.id}
                      id={`${id}-p-${p.id}`}
                      active={isActive(`p-${p.id}`)}
                      cls={optCls(`p-${p.id}`)}
                      onPick={() => go(productHref(p), q)}
                    >
                      <span className="grid size-11 shrink-0 place-items-center overflow-hidden rounded-lg bg-gradient-to-br from-accent-50 to-accent-100 text-xl">
                        {p.imageUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element -- tiny thumbnail in a dropdown
                          <img src={p.imageUrl} alt="" className="size-full object-cover" />
                        ) : (
                          <span aria-hidden>{placeholderEmoji(p)}</span>
                        )}
                      </span>
                      <span className="min-w-0 flex-1">
                        <Highlight text={p.name} q={data.query} />
                        <span className="block text-xs text-ink-500">{p.categoryName}</span>
                      </span>
                      <span className="shrink-0 text-right">
                        <span className="block text-sm font-bold text-ink-900">
                          {formatInr(p.offer?.pricePaise ?? p.pricePaise)}
                        </span>
                        {p.mrpPaise > (p.offer?.pricePaise ?? p.pricePaise) && (
                          <span className="block text-xs text-ink-500 line-through">
                            {formatInr(p.mrpPaise)}
                          </span>
                        )}
                      </span>
                    </Opt>
                  ))}
                </Group>
              )}
              {(data.categories.length > 0 || data.schools.length > 0) && (
                <div className="grid gap-1 sm:grid-cols-2">
                  {data.categories.length > 0 && (
                    <Group title={S.categories}>
                      {data.categories.map((c) => (
                        <Opt
                          key={c.slug}
                          id={`${id}-c-${c.slug}`}
                          active={isActive(`c-${c.slug}`)}
                          cls={optCls(`c-${c.slug}`)}
                          onPick={() => go(`/c/${c.slug}`, q)}
                        >
                          <SearchIcon className="size-4 text-ink-500" />
                          <Highlight text={c.name} q={data.query} />
                        </Opt>
                      ))}
                    </Group>
                  )}
                  {data.schools.length > 0 && (
                    <Group title={S.schools}>
                      {data.schools.map((s) => (
                        <Opt
                          key={s.slug}
                          id={`${id}-s-${s.slug}`}
                          active={isActive(`s-${s.slug}`)}
                          cls={optCls(`s-${s.slug}`)}
                          onPick={() => go(`/schools/${s.slug}`, q)}
                        >
                          <SchoolIcon className="size-4 text-ink-500" />
                          <span className="min-w-0">
                            <Highlight text={s.name} q={data.query} />
                            <span className="block text-xs text-ink-500">{s.city}</span>
                          </span>
                        </Opt>
                      ))}
                    </Group>
                  )}
                </div>
              )}
              {data.products.length + data.categories.length + data.schools.length === 0 && (
                <p className="px-3 py-3 text-sm text-ink-500">
                  {format(S.nothing, { q: q.trim() })}
                </p>
              )}
              <Link
                id={`${id}-all`}
                role="option"
                aria-selected={isActive('all')}
                href={`/search?q=${encodeURIComponent(q.trim())}` as Route}
                onClick={() => {
                  rememberSearch(q);
                  setOpen(false);
                }}
                className={`mt-1 block rounded-xl px-3 py-2.5 text-center text-sm font-semibold ${
                  isActive('all')
                    ? 'bg-brand-600 text-white'
                    : 'bg-brand-50 text-brand-700 hover:bg-brand-100'
                }`}
              >
                {format(S.seeAll, { q: q.trim() })}
              </Link>
            </>
          )}
        </div>
      )}
    </div>
  );
}

function Group({
  title,
  action,
  children,
}: {
  title: string;
  action?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <div className="py-1">
      <div className="flex items-center justify-between px-2.5 pt-1 pb-1.5">
        <p className="text-[11px] font-bold tracking-wide text-ink-500 uppercase">{title}</p>
        {action}
      </div>
      {children}
    </div>
  );
}

function Opt({
  id,
  active,
  cls,
  onPick,
  children,
}: {
  id: string;
  active: boolean;
  cls: string;
  onPick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      id={id}
      role="option"
      aria-selected={active}
      onClick={onPick}
      className={cls}
    >
      {children}
    </button>
  );
}

/** Bold the typed words inside a suggestion. */
function Highlight({ text, q }: { text: string; q: string }) {
  const words = q
    .split(/\s+/)
    .filter((w) => w.length > 1)
    .map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'));
  if (!words.length) return <span className="block truncate font-medium text-ink-900">{text}</span>;
  const parts = text.split(new RegExp(`(${words.join('|')})`, 'ig'));
  return (
    <span className="block truncate text-ink-900">
      {parts.map((p, i) =>
        i % 2 ? (
          <mark key={i} className="bg-transparent font-bold text-brand-700">
            {p}
          </mark>
        ) : (
          <span key={i}>{p}</span>
        ),
      )}
    </span>
  );
}
