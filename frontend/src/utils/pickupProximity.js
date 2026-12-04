import { formatTime } from './formatters';

const EARTH_RADIUS_METERS = 6371000;

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

function clampNumber(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

export function haversineDistanceMeters(coordA, coordB) {
  if (!Array.isArray(coordA) || !Array.isArray(coordB)) return Infinity;
  const [lng1, lat1] = coordA;
  const [lng2, lat2] = coordB;
  if (![lng1, lat1, lng2, lat2].every(Number.isFinite)) return Infinity;

  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(a));
}

export function getPickupProximityThresholds(expectedDepartureIso, now = new Date()) {
  const startMs = new Date(expectedDepartureIso).getTime();
  const minutesUntilStart = Number.isFinite(startMs)
    ? Math.max(0, (startMs - now.getTime()) / 60000)
    : 0;

  const softWarnKm = Number(clampNumber(2 + minutesUntilStart * 0.12, 2, 8).toFixed(1));
  const hardBlockKm = Number(clampNumber(8 + minutesUntilStart * 0.4, 8, 30).toFixed(1));

  return {
    minutesUntilStart: Math.round(minutesUntilStart),
    softWarnKm,
    hardBlockKm,
    softWarnMeters: Math.round(softWarnKm * 1000),
    hardBlockMeters: Math.round(hardBlockKm * 1000),
  };
}

export function formatDefaultEtaNote(expectedDepartureIso) {
  const timeText = formatTime(expectedDepartureIso);
  return timeText && timeText !== '--' ? `I'll reach by ${timeText}` : "I'll reach on time";
}

export function formatDistanceLabel(meters) {
  if (!Number.isFinite(meters)) return '';
  if (meters < 1000) return `${Math.round(meters)} m`;
  return `${(meters / 1000).toFixed(1)} km`;
}

function offsetCoordsByMeters(originCoords, metersNorth) {
  const [lng, lat] = originCoords;
  const deltaLat = metersNorth / 111320;
  return [Number(lng.toFixed(6)), Number((lat + deltaLat).toFixed(6))];
}

function getBrowserPosition() {
  return new Promise((resolve, reject) => {
    if (typeof navigator === 'undefined' || !navigator.geolocation) {
      reject({ code: 0, message: 'Geolocation unavailable' });
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) =>
        resolve([
          Number(pos.coords.longitude.toFixed(6)),
          Number(pos.coords.latitude.toFixed(6)),
        ]),
      (err) => reject(err),
      { enableHighAccuracy: true, timeout: 6500, maximumAge: 20000 }
    );
  });
}

function classifyDistanceResult(userCoordinates, pickupCoords, thresholds, simulated = false) {
  const distanceMeters = Math.round(haversineDistanceMeters(userCoordinates, pickupCoords));

  if (distanceMeters > thresholds.hardBlockMeters) {
    return {
      status: 'HARD_BLOCK',
      distanceMeters,
      userCoordinates,
      simulated,
      ...thresholds,
    };
  }

  if (distanceMeters > thresholds.softWarnMeters) {
    return {
      status: 'SOFT_WARN',
      distanceMeters,
      userCoordinates,
      simulated,
      ...thresholds,
    };
  }

  return {
    status: 'OK',
    distanceMeters,
    userCoordinates,
    simulated,
    ...thresholds,
  };
}

export async function evaluatePickupProximity({
  pickupLocation,
  expectedDepartureIso,
  devSimMode = 'real',
}) {
  const pickupCoords = pickupLocation?.coordinates?.coordinates;
  const thresholds = getPickupProximityThresholds(expectedDepartureIso);

  // Simulator only active in local Vite development builds
  if (import.meta.env.DEV && devSimMode && devSimMode !== 'real') {
    if (devSimMode === 'denied') {
      return { status: 'GPS_BLOCKED', reason: 'DENIED', simulated: true, ...thresholds };
    }
    if (devSimMode === 'gps_off') {
      return { status: 'GPS_BLOCKED', reason: 'GPS_OFF', simulated: true, ...thresholds };
    }
    if (devSimMode === 'timeout') {
      return { status: 'GPS_TIMEOUT', reason: 'TIMEOUT', simulated: true, ...thresholds };
    }
    if (devSimMode === 'near') {
      const simCoords = offsetCoordsByMeters(pickupCoords, 180);
      return classifyDistanceResult(simCoords, pickupCoords, thresholds, true);
    }
    if (devSimMode === 'away') {
      const midMeters = Math.round((thresholds.softWarnMeters + thresholds.hardBlockMeters) / 2);
      const simCoords = offsetCoordsByMeters(pickupCoords, midMeters);
      return classifyDistanceResult(simCoords, pickupCoords, thresholds, true);
    }
    if (devSimMode === 'far') {
      const farMeters = Math.max(thresholds.hardBlockMeters + 12000, 38000);
      const simCoords = offsetCoordsByMeters(pickupCoords, farMeters);
      return classifyDistanceResult(simCoords, pickupCoords, thresholds, true);
    }
  }

  try {
    const userCoordinates = await getBrowserPosition();
    return classifyDistanceResult(userCoordinates, pickupCoords, thresholds, false);
  } catch (err) {
    if (err?.code === 1) {
      return { status: 'GPS_BLOCKED', reason: 'DENIED', simulated: false, ...thresholds };
    }
    if (err?.code === 2) {
      return { status: 'GPS_BLOCKED', reason: 'GPS_OFF', simulated: false, ...thresholds };
    }
    if (err?.code === 3) {
      return { status: 'GPS_TIMEOUT', reason: 'TIMEOUT', simulated: false, ...thresholds };
    }
    return { status: 'GPS_TIMEOUT', reason: 'UNSUPPORTED', simulated: false, ...thresholds };
  }
}

export const DEV_GPS_MODES = [
  { id: 'real', label: 'Real GPS' },
  { id: 'near', label: 'Near (~0.2 km)' },
  { id: 'away', label: 'Away (Warn zone)' },
  { id: 'far', label: 'Far (Blocked)' },
  { id: 'denied', label: 'Denied' },
  { id: 'timeout', label: 'Timeout' },
];

