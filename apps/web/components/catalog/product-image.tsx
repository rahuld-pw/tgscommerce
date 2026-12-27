import Image from 'next/image';

/**
 * Catalogue image through the Next.js optimizer (resized AVIF/WebP, long cache; D-100). The
 * parent sets the box (relative, sized); `sizes` tells the browser which width to fetch.
 * IMAGE_OPTIMIZATION=off at build time serves the original files instead (next.config.ts).
 */
export function ProductImage({
  src,
  alt,
  sizes,
  priority = false,
  fit = 'cover',
}: {
  src: string;
  alt: string;
  sizes: string;
  priority?: boolean;
  fit?: 'cover' | 'contain';
}) {
  return (
    <Image
      src={src}
      alt={alt}
      fill
      sizes={sizes}
      priority={priority}
      className={fit === 'contain' ? 'object-contain' : 'object-cover'}
    />
  );
}
