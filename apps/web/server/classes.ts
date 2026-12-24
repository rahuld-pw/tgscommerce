import 'server-only';
import { getClassLevels, TtlCache } from '@gk/core';
import { type ClassLevel, setClassLevels } from '@gk/validators';
import { db } from './db';

/**
 * Admin-named class levels (D-186), cached 30 s. Loading them also points `gradeLabel()` and
 * `activeGrades()` at them for this server process, so await `classesReady()` before rendering
 * class names; call `classLevelsChanged()` after saving.
 */
const cache = new TtlCache<'levels', Promise<ClassLevel[]>>(30_000, 1);

export function classLevelsChanged() {
  cache.clear();
}

export function classesReady(): Promise<ClassLevel[]> {
  let hit = cache.get('levels');
  if (!hit) {
    hit = getClassLevels(db()).then((l) => {
      setClassLevels(l);
      return l;
    });
    hit.catch(() => cache.delete('levels'));
    cache.set('levels', hit);
  }
  return hit;
}
