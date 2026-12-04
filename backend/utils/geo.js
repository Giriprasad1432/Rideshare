const EARTH_RADIUS_METERS = 6371000;

function toRadians(deg) {
  return (deg * Math.PI) / 180;
}

/**
 * Computes great-circle distance in meters between two GeoJSON [lng, lat] points.
 * @param {[number, number]} coordA
 * @param {[number, number]} coordB
 * @returns {number}
 */
function haversineDistanceMeters(coordA, coordB) {
  const [lng1, lat1] = coordA;
  const [lng2, lat2] = coordB;

  const dLat = toRadians(lat2 - lat1);
  const dLng = toRadians(lng2 - lng1);
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos(toRadians(lat1)) * Math.cos(toRadians(lat2)) * Math.sin(dLng / 2) ** 2;

  return 2 * EARTH_RADIUS_METERS * Math.asin(Math.sqrt(a));
}

function metersToRadians(meters) {
  return meters / EARTH_RADIUS_METERS;
}

function getDepartureWindow(expectedDeparture, maxWaitingTimeMinutes = 30) {
  const start = new Date(expectedDeparture);
  const end = new Date(start.getTime() + maxWaitingTimeMinutes * 60 * 1000);
  return { start, end };
}

function windowsOverlap(winA, winB) {
  return winA.start <= winB.end && winB.start <= winA.end;
}

function computeCompatibilityScore({
  pickupDistanceMeters,
  destinationDistanceMeters,
  departureDiffMinutes,
  maxPickupMeters,
  maxDestinationMeters,
  maxTimeDiffMinutes = 60,
}) {
  const pickupScore = Math.max(0, 1 - pickupDistanceMeters / Math.max(maxPickupMeters, 1));
  const destScore = Math.max(0, 1 - destinationDistanceMeters / Math.max(maxDestinationMeters, 1));
  const timeScore = Math.max(0, 1 - departureDiffMinutes / Math.max(maxTimeDiffMinutes, 1));

  // Weighted score out of 100 (40% pickup, 40% destination, 20% time)
  return Math.round((pickupScore * 0.4 + destScore * 0.4 + timeScore * 0.2) * 100);
}

function clampNumber(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

function getPickupProximityThresholds(expectedDeparture, now = new Date()) {
  const startMs = new Date(expectedDeparture).getTime();
  const minutesUntilStart = Number.isFinite(startMs)
    ? Math.max(0, (startMs - now.getTime()) / 60000)
    : 0;

  const softWarnKm = Number(clampNumber(2 + minutesUntilStart * 0.12, 2, 8).toFixed(1));
  const hardBlockKm = Number(clampNumber(8 + minutesUntilStart * 0.4, 8, 30).toFixed(1));

  return {
    minutesUntilStart: Math.round(minutesUntilStart),
    softWarnMeters: Math.round(softWarnKm * 1000),
    hardBlockMeters: Math.round(hardBlockKm * 1000),
    softWarnKm,
    hardBlockKm,
  };
}

module.exports = {
  EARTH_RADIUS_METERS,
  haversineDistanceMeters,
  metersToRadians,
  getDepartureWindow,
  windowsOverlap,
  computeCompatibilityScore,
  getPickupProximityThresholds,
};

