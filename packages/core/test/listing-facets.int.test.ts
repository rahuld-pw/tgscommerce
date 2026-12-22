import { afterAll, describe, expect, it } from 'vitest';
import { listingFacets } from '../src';
import { db, handle } from './helpers';

afterAll(() => handle.close());

describe('listing filters show only values present in scope (D-143)', () => {
  it('textbooks offer boards, subjects and classes; uniforms offer no subjects', async () => {
    const books = await listingFacets(db, { categorySlug: 'textbooks' });
    const kinds = books.terms.map((f) => f.kind);
    expect(kinds).toContain('board');
    expect(kinds).toContain('subject');
    expect(books.grades).toEqual(expect.arrayContaining([1, 5, 8]));
    expect(books.hasItems).toBe(true);
    expect(books.hasKits).toBe(false);
    for (const f of books.terms) for (const term of f.terms) expect(term.count).toBeGreaterThan(0);

    const uniforms = await listingFacets(db, { categorySlug: 'uniforms' });
    expect(uniforms.terms.map((f) => f.kind)).not.toContain('subject');
    expect(uniforms.grades).not.toContain(11);
  });

  it('the kits category offers kits only, and search narrows by its text', async () => {
    const kits = await listingFacets(db, { categorySlug: 'kits' });
    expect(kits.hasKits).toBe(true);
    expect(kits.hasItems).toBe(false);

    const physics = await listingFacets(db, { q: 'physics' });
    const subjects = physics.terms.find((f) => f.kind === 'subject')?.terms.map((x) => x.slug);
    expect(subjects).toContain('physics');
    expect(subjects).not.toContain('hindi');

    const none = await listingFacets(db, { q: 'zzqqxx-nothing' });
    expect(none).toEqual({
      terms: [],
      schoolSlugs: [],
      grades: [],
      hasKits: false,
      hasItems: false,
      hasOwnBrand: false,
    });
  });
});
