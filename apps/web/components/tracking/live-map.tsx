'use client';

import 'maplibre-gl/dist/maplibre-gl.css';
import type * as MapLibre from 'maplibre-gl';
import type { Map as MapLibreMap, Marker } from 'maplibre-gl';
import { useRouter } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import type { LiveTracking } from '@gk/core';
import { backgroundFetch } from '@/lib/background-fetch';
import { format, t } from '@/lib/i18n';
import { MAP_STYLE_URL } from '@/lib/map-style';

/** How often the order page asks where the delivery is. */
const POLL_MS = 15_000;
const L = t.orders.live;

/** A round marker: the delivery person (brand) or the address (dark pin). */
function dot(kind: 'rider' | 'home', label: string): HTMLElement {
  const el = document.createElement('div');
  el.setAttribute('role', 'img');
  el.setAttribute('aria-label', label);
  el.dataset.marker = kind;
  el.className =
    kind === 'rider'
      ? 'grid size-9 place-items-center rounded-full border-[3px] border-white bg-brand-600 text-base shadow-lg'
      : 'grid size-8 place-items-center rounded-full border-[3px] border-white bg-ink-900 text-sm shadow-lg';
  el.textContent = kind === 'rider' ? '🛵' : '🏠';
  return el;
}

/** Move the rider marker and, until the customer pans, keep both points in view. */
function place(
  maplibre: typeof MapLibre,
  m: MapLibreMap | null,
  r: Marker | null,
  userMoved: boolean,
  v: LiveTracking,
) {
  if (!m || !r || !v.position) return;
  r.setLngLat([v.position.lng, v.position.lat]).addTo(m);
  if (userMoved) return;
  if (v.destination) {
    const b = new maplibre.LngLatBounds();
    b.extend([v.position.lng, v.position.lat]);
    b.extend([v.destination.lng, v.destination.lat]);
    m.fitBounds(b, { padding: 56, maxZoom: 16, duration: 600 });
  } else m.easeTo({ center: [v.position.lng, v.position.lat], zoom: 15, duration: 600 });
}

const timeOf = (iso: string) =>
  new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

/**
 * Live tracking on the customer's order page (D-205): an OpenFreeMap map with the delivery
 * person and the address pin, refreshed every 15 s. When the drop is no longer out, the page
 * reloads so the status and timeline update.
 */
export function LiveMap({ shipmentId, initial }: { shipmentId: string; initial: LiveTracking }) {
  const router = useRouter();
  const [live, setLive] = useState(initial);
  const [mapFailed, setMapFailed] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const map = useRef<MapLibreMap | null>(null);
  const rider = useRef<Marker | null>(null);
  const moved = useRef(false);
  const latest = useRef(initial);

  // Poll for the latest position.
  useEffect(() => {
    let stop = false;
    const tick = async () => {
      try {
        const res = await backgroundFetch(`/api/v1/me/shipments/${shipmentId}/live`);
        if (!res.ok || stop) return;
        const next = (await res.json()) as LiveTracking;
        if (stop) return;
        if (!next.active) {
          stop = true;
          router.refresh();
          return;
        }
        setLive(next);
      } catch {
        // Offline for a moment: try again on the next tick.
      }
    };
    const id = window.setInterval(() => void tick(), POLL_MS);
    return () => {
      stop = true;
      window.clearInterval(id);
    };
  }, [shipmentId, router]);

  // Draw the map once; markers follow `live`.
  useEffect(() => {
    let cancelled = false;
    let instance: MapLibreMap | null = null;
    void (async () => {
      try {
        const maplibre = await import('maplibre-gl');
        if (cancelled || !box.current) return;
        const start = latest.current;
        const centre = start.position ?? start.destination ?? start.store;
        instance = new maplibre.Map({
          container: box.current,
          style: MAP_STYLE_URL,
          center: centre ? [centre.lng, centre.lat] : [77.5946, 12.9716],
          zoom: centre ? 14 : 11,
          attributionControl: { compact: true },
          cooperativeGestures: true,
        });
        instance.addControl(new maplibre.NavigationControl({ showCompass: false }), 'top-right');
        instance.on('dragstart', () => (moved.current = true));
        instance.on('error', () => undefined);
        map.current = instance;
        if (start.destination)
          new maplibre.Marker({ element: dot('home', L.you) })
            .setLngLat([start.destination.lng, start.destination.lat])
            .addTo(instance);
        rider.current = new maplibre.Marker({ element: dot('rider', L.rider) });
        place(maplibre, instance, rider.current, moved.current, latest.current);
      } catch {
        // No WebGL or the library failed to load: the text above still tells the story.
        if (!cancelled) setMapFailed(true);
      }
    })();
    return () => {
      cancelled = true;
      instance?.remove();
      map.current = null;
      rider.current = null;
    };
  }, []);

  useEffect(() => {
    latest.current = live;
    if (!map.current) return;
    void import('maplibre-gl').then((m) =>
      place(m, map.current, rider.current, moved.current, live),
    );
  }, [live]);

  const who = live.agentFirstName
    ? format(L.onTheWay, { name: live.agentFirstName })
    : L.onTheWayNoName;
  return (
    <div
      className="overflow-hidden rounded-2xl bg-canvas ring-1 ring-ink-300/50"
      data-testid="live-tracking"
    >
      <div className="flex flex-wrap items-start justify-between gap-2 px-4 py-3 text-sm">
        <div className="min-w-0">
          <p className="flex items-center gap-2 font-semibold text-ink-900">
            <span aria-hidden className="size-2.5 animate-pulse rounded-full bg-success" />
            {L.title} · {who}
          </p>
          <p className="text-ink-700" data-testid="live-summary">
            {!live.position
              ? L.waiting
              : live.etaMinutes != null && live.distanceKm != null
                ? `${format(L.eta, { min: live.etaMinutes })} · ${format(L.distance, {
                    km: live.distanceKm.toFixed(1),
                  })}`
                : L.noPin}
          </p>
        </div>
        {live.position && (
          <p className="shrink-0 text-xs text-ink-500" data-testid="live-updated">
            {format(L.updated, { time: timeOf(live.position.updatedAt) })}
          </p>
        )}
      </div>
      {!mapFailed && (
        <div
          ref={box}
          className="h-64 w-full bg-ink-100 sm:h-80"
          role="region"
          aria-label={L.mapLabel}
          data-testid="live-map"
        />
      )}
    </div>
  );
}
