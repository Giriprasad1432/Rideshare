import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Crosshair, LocateFixed, MapPin, Navigation, Route, Users } from 'lucide-react';
import {
  computeGroupTravelMarker,
  fetchRoadRoute,
  formatRouteEta,
} from '../../utils/journeyMapHelpers';
import { loadLeafletSdk } from '../../utils/leafletLoader';
import { haversineDistanceMeters } from '../../utils/pickupProximity';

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

function createGroupRideMarkerHtml(clusterCount, usesOrganizer, isStale = false) {
  const bg = isStale ? '#d97706' : usesOrganizer ? '#059669' : '#0f766e';
  const haloBg = isStale ? 'rgba(217,119,6,0.22)' : 'rgba(16,185,129,0.28)';
  const countBadge =
    clusterCount > 1
      ? `<span style="position:absolute;top:-5px;right:-6px;min-width:18px;height:18px;border-radius:9999px;background:#0b1f16;color:#ffffff;font-size:10px;font-weight:800;display:flex;align-items:center;justify-content:center;padding:0 4px;border:2px solid #ffffff;">${clusterCount}</span>`
      : '';
  return `
    <div style="position:relative;width:40px;height:40px;display:flex;align-items:center;justify-content:center;">
      <div style="position:absolute;inset:-4px;border-radius:9999px;background:${haloBg};"></div>
      <div style="position:relative;width:36px;height:36px;border-radius:9999px;background:${bg};border:3px solid #ffffff;box-shadow:0 4px 14px rgba(5,150,105,0.45);display:flex;align-items:center;justify-content:center;color:#ffffff;">
        <svg width="17" height="17" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 2L4.5 20.29l.71.71L12 18l6.79 3 .71-.71z"/>
        </svg>
      </div>
      ${countBadge}
    </div>
  `;
}

/**
 * Interactive Leaflet + OpenStreetMap journey tracker showing pickup, destination,
 * road route + ETA, combined Group Ride marker (organizer-priority + fallback),
 * and switchable individual rider markers.
 */
export function LiveJourneyMap({
  pickupLocation,
  destination,
  memberLocations = [],
  journeyStatus = 'READY',
  currentUserId = '',
  organizerId = '',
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
  const [roadRoute, setRoadRoute] = useState(null);
  const [viewMode, setViewMode] = useState('group'); // 'group' | 'riders'
  const [followLive, setFollowLive] = useState(false);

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

  const { groupMarker, distantRiders } = useMemo(
    () => computeGroupTravelMarker(normalizedRiders, organizerId, anonymizeRiders),
    [normalizedRiders, organizerId, anonymizeRiders]
  );

  // Fetch OSRM driving route whenever pickup & destination change
  useEffect(() => {
    if (!pickupLngLat || !destLngLat) {
      setRoadRoute(null);
      return undefined;
    }

    const controller = new AbortController();
    fetchRoadRoute(pickupLngLat, destLngLat, { signal: controller.signal })
      .then((route) => {
        if (!controller.signal.aborted) {
          setRoadRoute(route);
        }
      })
      .catch(() => {
        // Fallback silently to straight line
      });

    return () => controller.abort();
  }, [pickupLngLat, destLngLat]);

  const routeSummaryLabel = useMemo(() => {
    if (roadRoute?.distanceMeters) {
      return formatRouteEta(roadRoute.distanceMeters, roadRoute.durationSeconds);
    }
    if (pickupLngLat && destLngLat) {
      const straightMeters = Math.round(haversineDistanceMeters(pickupLngLat, destLngLat));
      return formatRouteEta(straightMeters, 0);
    }
    return '';
  }, [roadRoute, pickupLngLat, destLngLat]);

  const fitAllPoints = useCallback(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    if (!map || !L) return;

    setFollowLive(false);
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

        map.on('dragstart', () => {
          setFollowLive(false);
        });

        const routeLayer = L.layerGroup().addTo(map);
        const ridersLayer = L.layerGroup().addTo(map);

        leafletRef.current = L;
        mapRef.current = map;
        routeLayerRef.current = routeLayer;
        ridersLayerRef.current = ridersLayer;
        setMapReady(true);

        window.requestAnimationFrame(() => map?.invalidateSize());
        window.setTimeout(() => map?.invalidateSize(), 200);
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

  // Draw Pickup, Destination, and road/straight route line
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    const routeLayer = routeLayerRef.current;
    if (!mapReady || !map || !L || !routeLayer) return;

    routeLayer.clearLayers();

    if (pickupLngLat && destLngLat) {
      const isLive = journeyStatus === 'IN_PROGRESS';
      const linePoints =
        roadRoute?.latLngs?.length >= 2
          ? roadRoute.latLngs
          : [
              [pickupLngLat[1], pickupLngLat[0]],
              [destLngLat[1], destLngLat[0]],
            ];

      if (isLive) {
        L.polyline(linePoints, {
          color: '#a7f3d0',
          weight: 8,
          opacity: 0.7,
        }).addTo(routeLayer);
      }

      L.polyline(linePoints, {
        color: '#059669',
        weight: isLive ? 4.5 : 3.5,
        opacity: isLive ? 0.92 : 0.7,
        dashArray: isLive ? undefined : '8 6',
      }).addTo(routeLayer);
    }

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

    if (!hasFittedBoundsRef.current || journeyStatus !== 'IN_PROGRESS') {
      hasFittedBoundsRef.current = true;
      fitAllPoints();
    }
  }, [
    mapReady,
    pickupLngLat,
    destLngLat,
    pickupLocation,
    destination,
    journeyStatus,
    roadRoute,
    fitAllPoints,
  ]);

  // Draw live Group Ride marker or individual rider pins
  useEffect(() => {
    const map = mapRef.current;
    const L = leafletRef.current;
    const ridersLayer = ridersLayerRef.current;
    if (!mapReady || !map || !L || !ridersLayer) return;

    ridersLayer.clearLayers();

    if (viewMode === 'group' && groupMarker) {
      const isStale = journeyStatus === 'NEEDS_CONFIRMATION';
      const icon = L.divIcon({
        className: '',
        html: createGroupRideMarkerHtml(groupMarker.clusterCount, groupMarker.usesOrganizer, isStale),
        iconSize: [40, 40],
        iconAnchor: [20, 20],
      });

      const marker = L.marker([groupMarker.lat, groupMarker.lng], { icon, zIndexOffset: 300 });
      marker.bindTooltip(
        isStale
          ? `Last seen (unconfirmed) · ${formatAgeLabel(groupMarker.updatedAt)}`
          : `Group Ride · ${groupMarker.sourceLabel} · ${formatAgeLabel(groupMarker.updatedAt)}`,
        { direction: 'top', offset: [0, -16] }
      );
      marker.addTo(ridersLayer);

      // Show any rider >400m away from the group cab so no one is missed
      distantRiders.forEach((rider) => {
        const html = `<div style="display:flex;align-items:center;justify-content:center;width:30px;height:30px;border-radius:9999px;background:#0284c7;color:#ffffff;font-weight:800;font-size:11px;border:2.5px solid #ffffff;box-shadow:0 3px 10px rgba(2,132,199,0.35);">${escapeHtml(
          rider.initials
        )}</div>`;
        const pIcon = L.divIcon({
          className: '',
          html,
          iconSize: [30, 30],
          iconAnchor: [15, 15],
        });
        const distStr =
          rider.distanceFromGroupMeters >= 1000
            ? `${(rider.distanceFromGroupMeters / 1000).toFixed(1)} km from group`
            : `${rider.distanceFromGroupMeters} m from group`;
        L.marker([rider.lat, rider.lng], { icon: pIcon, zIndexOffset: 200 })
          .bindTooltip(`${rider.displayName} · ${distStr}`, {
            direction: 'top',
            offset: [0, -12],
          })
          .addTo(ridersLayer);
      });

      if (followLive) {
        map.panTo([groupMarker.lat, groupMarker.lng], { animate: true });
      }
      return;
    }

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

    if (followLive && groupMarker) {
      map.panTo([groupMarker.lat, groupMarker.lng], { animate: true });
    }
  }, [mapReady, viewMode, groupMarker, distantRiders, normalizedRiders, followLive, journeyStatus]);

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

      {/* Top-left Route Distance / ETA & Group Status Pill */}
      <div className="pointer-events-none absolute left-2.5 top-2.5 z-[400] flex max-w-[60%] flex-wrap gap-1.5">
        {routeSummaryLabel && (
          <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#0b1f16] shadow-sm ring-1 ring-emerald-950/10">
            <Route className="h-3 w-3 text-emerald-600" />
            {routeSummaryLabel}
          </span>
        )}
        {groupMarker && (
          <span
            className={`inline-flex items-center gap-1 truncate rounded-full px-2.5 py-1 text-[11px] font-bold text-white shadow-sm ${
              journeyStatus === 'NEEDS_CONFIRMATION' ? 'bg-amber-600' : 'bg-emerald-600'
            }`}
          >
            <Navigation className="h-3 w-3 shrink-0" />
            <span className="truncate">
              {journeyStatus === 'NEEDS_CONFIRMATION'
                ? 'Location unconfirmed (paused)'
                : groupMarker.sourceLabel}
            </span>
          </span>
        )}
      </div>

      {/* Bottom Legend + Group/All Switcher */}
      <div className="absolute bottom-2.5 left-2.5 right-2.5 z-[400] flex flex-wrap items-center justify-between gap-1.5 pointer-events-none">
        <div className="flex flex-wrap gap-1.5">
          <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#0b1f16] shadow-sm ring-1 ring-emerald-950/10">
            <span className="h-2 w-2 rounded-full bg-emerald-600" />
            Pickup
          </span>
          <span className="inline-flex items-center gap-1 rounded-full bg-white/95 px-2.5 py-1 text-[11px] font-bold text-[#0b1f16] shadow-sm ring-1 ring-emerald-950/10">
            <span className="h-2 w-2 rounded-full bg-[#0b1f16]" />
            Drop
          </span>
        </div>

        {!anonymizeRiders && normalizedRiders.length > 0 && (
          <div className="pointer-events-auto inline-flex rounded-full bg-white/95 p-0.5 shadow-sm ring-1 ring-emerald-950/10">
            <button
              type="button"
              onClick={() => setViewMode('group')}
              className={`rounded-full px-2.5 py-0.5 text-[10px] font-bold transition ${
                viewMode === 'group' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:text-[#0b1f16]'
              }`}
            >
              Group pin
            </button>
            <button
              type="button"
              onClick={() => setViewMode('riders')}
              className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[10px] font-bold transition ${
                viewMode === 'riders' ? 'bg-emerald-600 text-white' : 'text-slate-600 hover:text-[#0b1f16]'
              }`}
            >
              <Users className="h-2.5 w-2.5" />
              All ({normalizedRiders.length})
            </button>
          </div>
        )}
      </div>

      {/* Top-right Map Recenter / Follow Controls */}
      <div className="absolute right-2.5 top-2.5 z-[400] flex flex-col items-end gap-1.5">
        <button
          type="button"
          onClick={fitAllPoints}
          title="Recenter map on full route"
          className="inline-flex items-center gap-1 rounded-xl bg-white/95 px-2.5 py-1.5 text-[11px] font-bold text-[#0b1f16] shadow-sm ring-1 ring-emerald-950/10 transition hover:bg-emerald-50"
        >
          <Crosshair className="h-3.5 w-3.5 text-emerald-700" />
          Fit route
        </button>
        {groupMarker && (
          <button
            type="button"
            onClick={() => {
              setFollowLive((prev) => {
                const next = !prev;
                if (next && mapRef.current) {
                  mapRef.current.setView([groupMarker.lat, groupMarker.lng], 16, { animate: true });
                }
                return next;
              });
            }}
            title="Auto-follow moving group location"
            className={`inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold shadow-sm ring-1 transition ${
              followLive
                ? 'bg-emerald-600 text-white ring-emerald-600'
                : 'bg-white/95 text-[#0b1f16] ring-emerald-950/10 hover:bg-emerald-50'
            }`}
          >
            <LocateFixed className="h-3.5 w-3.5" />
            {followLive ? 'Following' : 'Follow'}
          </button>
        )}
      </div>
    </div>
  );
}
