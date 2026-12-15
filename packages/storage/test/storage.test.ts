import { mkdtemp } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { assertValidKey, createLocalStorage, sniffImageType } from '../src';

describe('keys', () => {
  it.each(['../etc/passwd', '/abs', 'a//b', 'UPPER.png', 'a/../b'])('rejects %s', (k) =>
    expect(() => assertValidKey(k)).toThrow(),
  );
  it('accepts normal keys', () =>
    expect(() => assertValidKey('products/abc/1.webp')).not.toThrow());
});

describe('sniffImageType', () => {
  it('detects by magic bytes', () => {
    expect(sniffImageType(new Uint8Array([0xff, 0xd8, 0xff, 0xe0]))).toBe('image/jpeg');
    expect(sniffImageType(new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d]))).toBe('image/png');
    expect(sniffImageType(new TextEncoder().encode('RIFF....WEBPVP8 '))).toBe('image/webp');
    expect(sniffImageType(new TextEncoder().encode('<svg onload=alert(1)>'))).toBeNull();
  });
});

describe('local storage', () => {
  it('round-trips files and builds public URLs', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'gk-storage-'));
    const s = createLocalStorage({ dir });
    await s.put('products/x/1.png', new Uint8Array([1, 2, 3]), 'image/png');
    expect(await s.read('products/x/1.png')).toEqual(new Uint8Array([1, 2, 3]));
    expect(s.publicUrl('products/x/1.png')).toBe('/api/v1/media/products/x/1.png');
    await s.delete('products/x/1.png');
    expect(await s.read('products/x/1.png')).toBeNull();
  });
});

describe('private objects', () => {
  it('are stored outside the public directory', async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), 'gk-storage-'));
    const s = createLocalStorage({ dir });
    await s.putPrivate('pod/x/1.jpg', new Uint8Array([9]), 'image/jpeg');
    expect(await s.readPrivate('pod/x/1.jpg')).toEqual(new Uint8Array([9]));
    // The public reader (media route) cannot see it.
    expect(await s.read('pod/x/1.jpg')).toBeNull();
    await expect(s.readPrivate('../x')).rejects.toThrow();
  });
});
