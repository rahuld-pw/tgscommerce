import { describe, expect, it } from 'vitest';
import {
  BUILTIN_SYNONYMS,
  correctWord,
  normaliseQuery,
  parseQuery,
  planQuery,
  planTsQuery,
} from '../src/catalog/query-words';

const lex = new Set([
  'mathematics',
  'textbook',
  'science',
  'english',
  'notebook',
  'geometry',
  'box',
  'sharpener',
  'crayons',
]);

describe('search query words (D-176)', () => {
  it('reads classes the way parents write them', () => {
    expect(parseQuery('class 5 maths')).toEqual({ words: ['maths'], grade: 5 });
    expect(parseQuery('Std V English')).toEqual({ words: ['english'], grade: 5 });
    expect(parseQuery('5th std science')).toEqual({ words: ['science'], grade: 5 });
    expect(parseQuery('maths 8th')).toEqual({ words: ['maths'], grade: 8 });
    expect(parseQuery('class-10 books')).toEqual({ words: ['books'], grade: 10 });
    expect(parseQuery('class10')).toEqual({ words: [], grade: 10 });
    expect(parseQuery('UKG kit').grade).toBe(0);
    expect(parseQuery('LKG').grade).toBe(-1);
    expect(parseQuery('nursery rhymes').grade).toBe(-2);
    // Not a class: a plain number, or "class" with nothing after it.
    expect(parseQuery('ruler 30 cm')).toEqual({ words: ['ruler', '30', 'cm'], grade: null });
    expect(parseQuery('class 15').grade).toBeNull();
  });

  it('fixes typos against the catalogue words only', () => {
    expect(correctWord('mathmatics', lex)).toBe('mathematics');
    expect(correctWord('sciense', lex)).toBe('science');
    expect(correctWord('notbook', lex)).toBe('notebook');
    expect(correctWord('geom', lex)).toBeNull(); // a prefix, already matches
    expect(correctWord('box', lex)).toBeNull(); // short
    expect(correctWord('xylophone', lex)).toBeNull(); // nothing close
  });

  it('plans synonyms, plurals and fixes into a tsquery', () => {
    const p = planQuery('Class 5 maths textbooks', BUILTIN_SYNONYMS, lex);
    expect(p.grade).toBe(5);
    expect(p.corrected).toBeNull();
    expect(planTsQuery(p)).toBe('(maths:* | mathematics:*) & (textbooks:* | book:* | textbook:*)');
    const t = planQuery('mathmatics sharpner', BUILTIN_SYNONYMS, lex);
    expect(t.corrected).toBe('mathematics sharpner');
    expect(planTsQuery(t, 'any')).toBe(
      '(mathmatics:* | mathematics:*) | (sharpner:* | sharpener:*)',
    );
    expect(planTsQuery(planQuery('evs', BUILTIN_SYNONYMS, lex))).toBe(
      '(evs:* | environmental:* <-> studies:* | environment:*)',
    );
    expect(normaliseQuery('  Class 5  Maths!! ')).toBe('class 5 maths');
  });
});
