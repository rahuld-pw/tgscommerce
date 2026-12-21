import { useEffect, useState } from 'react';
import { api, call, type Schemas } from './api';
import { t } from './i18n';

type Brand = Schemas['SiteBrand'];

let cached: Brand | null = null;
let loading: Promise<Brand> | null = null;

/** Shop name and logo set by admins (D-122); the built-in name until it loads or offline. */
export function useBrand(): Brand {
  const [brand, setBrand] = useState<Brand>(
    cached ?? { shopName: t.app.name, showName: true, logoUrl: null },
  );
  useEffect(() => {
    if (cached) return;
    loading ??= call(api.GET('/site/brand'));
    let live = true;
    loading
      .then((b) => {
        cached = b;
        if (live) setBrand(b);
      })
      .catch(() => {
        loading = null;
      });
    return () => {
      live = false;
    };
  }, []);
  return brand;
}
