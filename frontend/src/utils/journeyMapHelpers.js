import { haversineDistanceMeters } from './pickupProximity';

const GROUP_CLUSTER_RADIUS_METERS = 400;
const FRESH_LOCATION_MAX_AGE_MS = 120 * 1000;

/**
 * Computes a single combined live Group Ride marker from available sharing riders.
 * Priority: Organizer (when sharing fresh GPS) anchors the ride cluster, otherwise
 * falls back to the freshest active member. Riders within 400m of the anchor are
 * averaged together to smooth GPS jitter; separated riders (>400m) are returned separately.
 */
export function computeGroupTravelMarker(
  normalizedRiders = [],
  organizerId = '',
  anonymize = false
) {
  if (!Array.isArray(normalizedRiders) || normalizedRiders.length === 0) {
    return { groupMarker: null, distantRiders: [] };
  }

  const now = Date.now();
  const withTime = normalizedRiders.map((r) => ({
    ...r,
    updatedMs: r.updatedAt ? new Date(r.updatedAt).getTime() : 0,
  }));

  const fresh = withTime.filter(
    (r) => r.updatedMs > 0 && now - r.updatedMs <= FRESH_LOCATION_MAX_AGE_MS
  );
  const pool = fresh.length > 0 ? fresh : withTime;
  const sorted = [...pool].sort((a, b) => b.updatedMs - a.updatedMs);

  const orgIdStr = organizerId ? String(organizerId) : '';
  const orgAnchor = orgIdStr ? sorted.find((r) => String(r.uid) === orgIdStr) : null;
  const anchor = orgAnchor || sorted[0];

  const clustered = [];
  const distantRiders = [];

  for (const rider of withTime) {
    const dist = haversineDistanceMeters([anchor.lng, anchor.lat], [rider.lng, rider.lat]);
    if (dist <= GROUP_CLUSTER_RADIUS_METERS) {
      clustered.push(rider);
    } else {
      distantRiders.push({ ...rider, distanceFromGroupMeters: Math.round(dist) });
    }
  }

  const count = clustered.length;
  const avgLat = clustered.reduce((sum, r) => sum + r.lat, 0) / count;
  const avgLng = clustered.reduce((sum, r) => sum + r.lng, 0) / count;
  const latestMs = Math.max(...clustered.map((r) => r.updatedMs || 0));

  let sourceLabel;
  if (anonymize) {
    sourceLabel = count > 1 ? `Live Group · ${count} sharing` : 'Live Group Ride';
  } else if (orgAnchor) {
    const extraPeers = count - 1;
    sourceLabel =
      extraPeers > 0 ? `Via Organizer + ${extraPeers} rider${extraPeers > 1 ? 's' : ''}` : 'Via Organizer';
  } else {
    const anchorFirst = (anchor.displayName || 'Rider').replace(' (You)', '').split(' ')[0];
    const extraPeers = count - 1;
    sourceLabel =
      extraPeers > 0
        ? `Via ${anchorFirst} + ${extraPeers} rider${extraPeers > 1 ? 's' : ''}`
        : `Via ${anchorFirst}`;
  }

  return {
    groupMarker: {
      lat: avgLat,
      lng: avgLng,
      updatedAt: latestMs > 0 ? new Date(latestMs).toISOString() : anchor.updatedAt,
      clusterCount: count,
      sourceLabel,
      usesOrganizer: Boolean(orgAnchor),
    },
    distantRiders,
  };
}

/**
 * Fetches driving road geometry + ETA/distance via free OSRM routing.
 * Returns null gracefully if unavailable so callers fall back to straight line.
 */
export async function fetchRoadRoute(pickupLngLat, destLngLat, { signal } = {}) {
  if (!Array.isArray(pickupLngLat) || !Array.isArray(destLngLat)) return null;
  const [pLng, pLat] = pickupLngLat;
  const [dLng, dLat] = destLngLat;

  try {
    const url = `https://router.project-osrm.org/route/v1/driving/${pLng},${pLat};${dLng},${dLat}?overview=full&geometries=geojson`;
    const res = await fetch(url, { signal });
    if (!res.ok) return null;
    const data = await res.json();
    const route = data?.routes?.[0];
    const coords = route?.geometry?.coordinates;
    if (!Array.isArray(coords) || coords.length < 2) return null;

    return {
      // Convert GeoJSON [lng, lat] -> Leaflet [lat, lng]
      latLngs: coords.map(([lng, lat]) => [lat, lng]),
      distanceMeters: Math.round(route.distance || 0),
      durationSeconds: Math.round(route.duration || 0),
    };
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    return null;
  }
}

export function formatRouteEta(distanceMeters, durationSeconds) {
  const parts = [];
  if (typeof distanceMeters === 'number' && distanceMeters > 0) {
    parts.push(
      distanceMeters < 1000
        ? `${distanceMeters} m`
        : `${(distanceMeters / 1000).toFixed(1)} km`
    );
  }
  if (typeof durationSeconds === 'number' && durationSeconds > 0) {
    const mins = Math.max(1, Math.round(durationSeconds / 60));
    parts.push(`~${mins} min`);
  }
  return parts.join(' · ');
}

