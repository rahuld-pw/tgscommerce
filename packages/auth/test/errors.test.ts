import { describe, expect, it } from 'vitest';
import { AuthError, isAuthError } from '../src/types';

describe('isAuthError', () => {
  it('recognises an AuthError from another copy of the package (bundler duplicates)', () => {
    const foreign = Object.assign(new Error('forbidden'), { name: 'AuthError', code: 'forbidden' });
    expect(foreign instanceof AuthError).toBe(false);
    expect(isAuthError(foreign)).toBe(true);
    expect(isAuthError(new AuthError('rate_limited'))).toBe(true);
    expect(isAuthError(new Error('AuthError'))).toBe(false);
    expect(isAuthError({ name: 'AuthError', code: 'x' })).toBe(false);
  });
});
