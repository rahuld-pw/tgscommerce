/**
 * Pure query understanding for catalogue search (D-176): class words, synonyms and typo fixes.
 * No I/O; the search provider feeds it the synonym map and the catalogue's own words.
 */

/** Grades: -2 Nursery, -1 LKG, 0 UKG, 1..12 (D-013). */
const CLASS_WORDS = new Set(['class', 'cl', 'std', 'standard', 'grade', 'gr', 'cls', 'klass']);
const ROMAN: Record<string, number> = {
  i: 1,
  ii: 2,
  iii: 3,
  iv: 4,
  v: 5,
  vi: 6,
  vii: 7,
  viii: 8,
  ix: 9,
  x: 10,
  xi: 11,
  xii: 12,
};
const NAMED: Record<string, number> = {
  nursery: -2,
  prenursery: -2,
  playgroup: -2,
  lkg: -1,
  ukg: 0,
  kg: 0,
  prekg: -1,
};

/** What parents type → what the catalogue says. Admin entries are added on top (D-176). */
export const BUILTIN_SYNONYMS: Record<string, string[]> = {
  maths: ['mathematics'],
  math: ['mathematics'],
  sci: ['science'],
  evs: ['environmental studies', 'environment'],
  eng: ['english'],
  hin: ['hindi'],
  kan: ['kannada'],
  sst: ['social science', 'social studies'],
  social: ['social science', 'social studies'],
  gk: ['general knowledge'],
  comp: ['computer'],
  computers: ['computer'],
  rubber: ['eraser'],
  sharpner: ['sharpener'],
  copy: ['notebook'],
  copies: ['notebook'],
  notebooks: ['notebook'],
  colours: ['colour', 'color'],
  colors: ['colour', 'color'],
  color: ['colour'],
  crayon: ['crayons'],
  tiffin: ['lunch box'],
  bottle: ['water bottle'],
  textbook: ['book'],
  textbooks: ['book'],
  books: ['book'],
  dress: ['uniform'],
  shoes: ['shoe'],
  socks: ['sock'],
  compass: ['geometry box'],
  instrument: ['geometry box'],
};

export interface ParsedQuery {
  /** Words still to match, lower case, letters and digits only. */
  words: string[];
  grade: number | null;
}

const clean = (s: string) =>
  s
    .toLowerCase()
    .normalize('NFKC')
    .replace(/[^\p{L}\p{N}\s-]+/gu, ' ')
    .replace(/(\p{L})-(\p{L})/gu, '$1$2')
    .split(/[\s-]+/u)
    .filter(Boolean);

/** Normalised form kept in the search log ("Class 5  Maths!" → "class 5 maths"). */
export function normaliseQuery(q: string): string {
  return clean(q).join(' ').slice(0, 100);
}

const ordinal = /^(\d{1,2})(st|nd|rd|th)$/;

/** Pull a class out of the words: "class 5", "std v", "5th", "5th std", "lkg", "grade-10". */
export function parseQuery(q: string): ParsedQuery {
  const t = clean(q.slice(0, 100));
  const words: string[] = [];
  let grade: number | null = null;
  const num = (w: string | undefined): number | null => {
    if (!w) return null;
    const o = ordinal.exec(w);
    const n = o ? Number(o[1]) : /^\d{1,2}$/.test(w) ? Number(w) : (ROMAN[w] ?? null);
    return n !== null && n >= 1 && n <= 12 ? n : null;
  };
  for (let i = 0; i < t.length; i++) {
    const w = t[i]!;
    if (grade === null && w in NAMED) {
      grade = NAMED[w]!;
      continue;
    }
    if (grade === null && CLASS_WORDS.has(w)) {
      const n = num(t[i + 1]);
      if (n !== null) {
        grade = n;
        i++;
        continue;
      }
    }
    if (grade === null) {
      const o = ordinal.exec(w);
      if (o && Number(o[1]) >= 1 && Number(o[1]) <= 12) {
        grade = Number(o[1]);
        if (CLASS_WORDS.has(t[i + 1] ?? '')) i++;
        continue;
      }
      // "class5", "std10"
      const glued = /^(class|std|grade|cl)(\d{1,2})$/.exec(w);
      if (glued && Number(glued[2]) >= 1 && Number(glued[2]) <= 12) {
        grade = Number(glued[2]);
        continue;
      }
    }
    words.push(w);
  }
  return { words: words.slice(0, 8), grade };
}

/** Trigrams the way pg_trgm builds them (two spaces before, one after). */
export function trigrams(word: string): Set<string> {
  const s = `  ${word} `;
  const out = new Set<string>();
  for (let i = 0; i + 3 <= s.length; i++) out.add(s.slice(i, i + 3));
  return out;
}

export function similarity(a: string, b: string): number {
  const x = trigrams(a);
  const y = trigrams(b);
  let common = 0;
  for (const g of x) if (y.has(g)) common++;
  return common / (x.size + y.size - common);
}

/**
 * The catalogue word a typo most likely meant ("mathmatics" → "mathematics"), or null when the
 * word is fine (known, a prefix of a known word, short, a number) or nothing is close enough.
 */
export function correctWord(word: string, lexicon: ReadonlySet<string>, min = 0.4): string | null {
  if (word.length < 4 || /\d/.test(word) || lexicon.has(word)) return null;
  let best: string | null = null;
  let score = min;
  for (const w of lexicon) {
    if (w.startsWith(word)) return null;
    if (Math.abs(w.length - word.length) > 3) continue;
    const s = similarity(word, w);
    if (s > score || (s === score && best !== null && w < best)) {
      best = w;
      score = s;
    }
  }
  return best;
}

export interface QueryPlan {
  /** One group per typed word: any of these may match (prefix for the typed word). */
  groups: { word: string; alternatives: string[] }[];
  grade: number | null;
  /** The words with typos fixed, when any were ("mathematics book"), for "Showing results for". */
  corrected: string | null;
}

const safe = (w: string) => w.replace(/[^\p{L}\p{N}]+/gu, '');

/** Build the plan: synonyms, singular forms and typo fixes per word. */
export function planQuery(
  q: string,
  synonyms: Readonly<Record<string, string[]>>,
  lexicon: ReadonlySet<string>,
): QueryPlan {
  const p = parseQuery(q);
  let changed = false;
  const groups = p.words.map((word) => {
    const alts = new Set<string>();
    const syn = synonyms[word] ?? [];
    for (const s of syn) alts.add(s.toLowerCase());
    if (word.length > 4 && word.endsWith('s') && lexicon.has(word.slice(0, -1)))
      alts.add(word.slice(0, -1));
    let fixed: string | null = null;
    if (!syn.length) {
      fixed = correctWord(word, lexicon);
      if (fixed) {
        alts.add(fixed);
        for (const s of synonyms[fixed] ?? []) alts.add(s.toLowerCase());
        changed = true;
      }
    }
    alts.delete(word);
    return { word, alternatives: [...alts], fixed };
  });
  return {
    groups: groups.map(({ word, alternatives }) => ({ word, alternatives })),
    grade: p.grade,
    corrected: changed ? groups.map((g) => g.fixed ?? g.word).join(' ') : null,
  };
}

/**
 * to_tsquery text for a plan: words AND-ed (`all`) or OR-ed (loose fallback); within a word
 * any alternative matches, multi-word alternatives as a phrase of prefixes.
 */
export function planTsQuery(plan: QueryPlan, mode: 'all' | 'any' = 'all'): string | null {
  const parts = plan.groups
    .map((g) => {
      const opts = [g.word, ...g.alternatives]
        .map((a) =>
          a
            .split(/\s+/)
            .map(safe)
            .filter(Boolean)
            .map((x) => `${x}:*`)
            .join(' <-> '),
        )
        .filter(Boolean);
      return opts.length ? `(${[...new Set(opts)].join(' | ')})` : null;
    })
    .filter((x): x is string => x !== null);
  return parts.length ? parts.join(mode === 'all' ? ' & ' : ' | ') : null;
}
