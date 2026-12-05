import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, MapPin, Navigation } from 'lucide-react';
import { loadLeafletSdk } from '../../utils/leafletLoader';

function extractLngLat(loc) {
  if (!loc) return null;
  if (Array.isArray(loc) && loc.length === 2) {
    const [lng, lat] = loc;
    if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
  }
  const coords = loc?.coordinates?.coordinates || loc?.coordinates;
  if (Array.isArray(coords) && coords.length === 2) {
    const [lng, lat] = coords;
    if (Number.isFinite(lng) && Number.isFinite(lat)) return [lng, lat];
  }
  return null;
}

function escapeHtml(text) {
  return String(text || '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

function formatAgeLabel(dateInput) {
  if (!dateInput) return 'just now';
  const diffSec = Math.max(0, Math.round((Date.now() - new Date(dateInput).getTime()) / 1000));
  if (diffSec < 10) return 'just now';
  if (diffSec < 60) return `${diffSec}s ago`;
  const mins = Math.round(diffSec / 60);
  return `${mins}m ago`;
}

function createPinMarkerHtml(letter, bgColor, ringColor = '#ffffff') {
  return `<div style="display:flex;align-items:center;justify-content:center;width:28px;height:28px;border-radius:9999px;background:${bgColor};color:#ffffff;font-weight:800;font-size:12px;border:2.5px solid ${ringColor};box-shadow:0 3px 10px rgba(11,31,22,0.28);">${escapeHtml(
    letter
  )}</div>`;
}

/**
 * Interactive Leaflet + OpenStreetMap journey tracker showing pickup, destination,
 * route line, and opt-in live locations of active passengers.
 */
export function LiveJourneyMap({
  pickupLocation,
  destination,
  memberLocations = [],
  journeyStatus = 'READY',
  currentUserId = '',
  anonymizeRiders = false,
  heightClass = 'h-64 sm:h-72',
}) {
  const hostRef = useRef(null);
  const mapRef = useRef(null);
  const leafletRef = useRef(null);
  const routeLayerRef = useRef(null);
  const ridersLayerRef = useRef(null);
  const hasFittedBoundsRef = useRef(false);

  const [loadError, setLoadError] = useState('');
  const [mapReady, setMapReady] = useState(false);

  const pickupLngLat = useMemo(() => extractLngLat(pickupLocation), [pickupLocation]);
  const destLngLat = useMemo(() => extractLngLat(destination), [destination]);

  const normalizedRiders = useMemo(() => {
    return (memberLocations || [])
      .map((entry, idx) => {
        const coords = extractLngLat(entry);
        if (!coords) return null;
        const userObj = entry?.userId && typeof entry.userId === 'object' ? entry.userId : null;
        const uid = String(userObj?._id || entry?.userId || `rider-${idx}`);
        const rawName = entry?.userName || userObj?.name || 'Rider';
        const displayName = anonymizeRiders
          ? `Shared Rider ${idx + 1}`
          : uid === String(currentUserId)
            ? `${rawName.split(' ')[0]} (You)`
            : rawName;
        const initials = anonymizeRiders
          ? `R${idx + 1}`
          : rawName
              .trim()
              .slice(0, 2)
              .toUpperCase();

        return {
          uid,
          isSelf: !anonymizeRiders && uid === String(currentUserId),
          displayName,
          initials,
          lng: coords[0],
          lat: coords[1],
          updatedAt: entry?.updatedAt || null,
        };
      })
      .filter(Boolean);
  }, [memberLocations, currentUserId, anonymizeRiders]);

  const fitAllPoints = useCallback(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!map || !L) return;

    const points = [];
    if (pickupLngLat) points.push([pickupLngLat[1], pickupLngLat[0]]);
    if (destLngLat) points.push([destLngLat[1], destLngLat[0]]);
    normalizedRiders.forEach((r) => points.push([r.lat, r.lng]));

    if (points.length === 0) return;
    if (points.length === 1) {
      map.setView(points[0], 15, { animate: true });
      return;
    }
    const bounds = L.latLngBounds(points);
    map.fitBounds(bounds, { padding: [36, 36], maxZoom: 16 });
  }, [pickupLngLat, destLngLat, normalizedRiders]);

  // Mount Leaflet inside a manually owned container div for React 19 safety
  useEffect(() => {
    let active = true;
    const hostEl = hostRef.current;
    if (!hostEl) return undefined;

    hasFittedBoundsRef.current = false;
    setLoadError('');
    setMapReady(false);

    const canvas = document.createElement('div');
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    hostEl.replaceChildren(canvas);

    loadLeafletSdk()
      .then((L) => {
        if (!active) return;

        const initialCenter = pickupLngLat
          ? [pickupLngLat[1], pickupLngLat[0]]
          : [18.1124, 83.4017];

        const map = L.map(canvas, {
          center: initialCenter,
          zoom: 14,
          zoomControl: true,
        });

        L.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', {
          attribution: '&copy; OpenStreetMap contributors',
          maxZoom: 19,
        }).addTo(map);

        const routeLayer = L.layerGroup().addTo(map);
        const ridersLayer = L.layerGroup().addTo(map);

        leafletRef.current = L;
        mapRef.current = map;
        routeLayerRef.current = routeLayer;
        ridersLayerRef.current = ridersLayer;
        setMapReady(true);
      })
      .catch((err) => {
        if (!active) return;
        setLoadError(err?.message || 'Unable to load map tiles.');
      });

    return () => {
      active = false;
      if (mapRef.current) {
        mapRef.current.remove();
        mapRef.current = null;
      }
      routeLayerRef.current = null;
      ridersLayerRef.current = null;
      leafletRef.current = null;
      hostEl.replaceChildren();
    };
  }, []);

  // Draw Pickup, Destination, and Route line
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    const routeLayer = routeLayerRef.current;
    if (!mapReady || !map || !L || !routeLayer) return;

    routeLayer.clearLayers();

    if (pickupLngLat) {
      const icon = L.divIcon({
        className: '',
        html: createPinMarkerHtml('P', '#059669'),
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker([pickupLngLat[1], pickupLngLat[0]], { icon })
        .bindPopup(
          `<div style="font-size:12px;"><strong>Pickup</strong><br/>${escapeHtml(
            pickupLocation?.address || 'Pickup point'
          )}</div>`
        )
        .addTo(routeLayer);
    }

    if (destLngLat) {
      const icon = L.divIcon({
        className: '',
        html: createPinMarkerHtml('D', '#0b1f16'),
        iconSize: [28, 28],
        iconAnchor: [14, 14],
      });
      L.marker([destLngLat[1], destLngLat[0]], { icon })
        .bindPopup(
          `<div style="font-size:12px;"><strong>Destination</strong><br/>${escapeHtml(
            destination?.address || 'Destination'
          )}</div>`
        )
        .addTo(routeLayer);
    }

    if (pickupLngLat && destLngLat) {
      const isLive = journeyStatus === 'IN_PROGRESS';
      L.polyline(
        [
          [pickupLngLat[1], pickupLngLat[0]],
          [destLngLat[1], destLngLat[0]],
        ],
        {
          color: '#059669',
          weight: isLive ? 4.5 : 3,
          opacity: isLive ? 0.85 : 0.65,
          dashArray: isLive ? undefined : '8 6',
        }
      ).addTo(routeLayer);
    }

    if (!hasFittedBoundsRef.current) {
      hasFittedBoundsRef.current = true;
      fitAllPoints();
    }
  }, [mapReady, pickupLngLat, destLngLat, pickupLocation, destination, journeyStatus, fitAllPoints]);

  // Draw live opt-in rider locations without resetting user's pan/zoom
  useEffect(() => {
    const L = leafletRef.current;
    const ridersLayer = ridersLayerRef.current;
    if (!mapReady || !L || !ridersLayer) return;

    ridersLayer.clearLayers();

    normalizedRiders.forEach((rider) => {
      const color = rider.isSelf ? '#0f766e' : '#0284c7';
      const html = `<div style="position:relative;display:flex;align-items:center;justify-content:center;width:32px;height:32px;border-radius:9999px;background:${color};color:#ffffff;font-weight:800;font-size:11px;border:3px solid #ffffff;box-shadow:0 4px 12px rgba(2,132,199,0.35);">${escapeHtml(
        rider.initials
      )}</div>`;
      const icon = L.divIcon({
        className: '',
        html,
        iconSize: [32, 32],
        iconAnchor: [16, 16],
      });

      const marker = L.marker([rider.lat, rider.lng], { icon, zIndexOffset: 200 });
      marker.bindTooltip(`${rider.displayName} · ${formatAgeLabel(rider.updatedAt)}`, {
        direction: 'top',
        offset: [0, -12],
      });
      marker.addTo(ridersLayer);
    });
  }, [mapReady, normalizedRiders]);

  if (loadError) {
    return (
      <div className="rounded-2xl border border-emerald-950/10 bg-[#f6faf7] p-4 text-xs text-[#0b1f16]">
        <div className="flex items-center gap-2 font-bold text-amber-800">
          <MapPin className="h-4 w-4 shrink-0" />
          <span>Interactive map unavailable ({loadError})</span>
        </div>
        <div className="mt-3 space-y-1.5 text-slate-600">
          <p>
            <strong className="text-[#0b1f16]">Pickup:</strong> {pickupLocation?.address || 'Set'}{' '}
            {pickupLngLat ? `(${pickupLngLat[1].toFixed(4)}, ${pickupLngLat[0].toFixed(4)})` : ''}
          </p>
          <p>
            <strong className="text-[#0b1f16]">Destination:</strong> {destination?.address || 'Set'}{' '}
            {destLngLat ? `(${destLngLat[1].toFixed(4)}, ${destLngLat[0].toFixed(4)})` : ''}
          </p>
          <p>
            <strong className="text-[#0b1f16]">Sharing live location:</strong>{' '}
            {normalizedRiders.length}{' '}
            {normalizedRiders.length === 1 ? 'passenger' : 'passengers'}
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="relative isolate z-0 overflow-hidden rounded-2xl border border-emerald-950/10 bg-[#eef5f0]">
      <div ref={hostRef} className={`w-full ${heightClass}`} />

      <div className="pointer-events-none absolute bottom-2.5 left-2.5 z-[400] flex flex-wrap gap-1.5">
        <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#0b1f16] shadow-sm ring-1 ring-emerald-950/10">
          <span className="h-2 w-2 rounded-full bg-emerald-600" />
          Pickup
        </span>
        <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#0b1f16] shadow-sm ring-1 ring-emerald-950/10">
          <span className="h-2 w-2 rounded-full bg-[#0b1f16]" />
          Drop
        </span>
        {normalizedRiders.length > 0 && (
          <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-teal-800 shadow-sm ring-1 ring-emerald-950/10">
            <Navigation className="h-3 w-3 text-teal-600" />
            {normalizedRiders.length} live
          </span>
        )}
      </div>

      <button
        type="button"
        onClick={fitAllPoints}
        title="Recenter map on route and riders"
        className="absolute right-2.5 top-2.5 z-[400] inline-flex items-center gap-1 rounded-xl bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-[#0b1f16] shadow-sm ring-1 ring-emerald-950/10 transition hover:bg-emerald-50"
      >
        <Crosshair className="h-3.5 w-3.5 text-emerald-700" />
        Fit route
      </button>
    </div>
  );
}

