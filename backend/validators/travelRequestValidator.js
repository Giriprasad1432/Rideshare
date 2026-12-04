const { isValidLngLat } = require('../models/schemas/locationSchema');
const AppError = require('../utils/AppError');
const { haversineDistanceMeters, getPickupProximityThresholds } = require('../utils/geo');

const PAST_DEPARTURE_GRACE_MS = 5 * 60 * 1000;

function parseOptionalUserCoordinates(rawCoords) {
  if (rawCoords === undefined || rawCoords === null) {
    return null;
  }
  const coords = Array.isArray(rawCoords) ? rawCoords : rawCoords.coordinates;
  if (!isValidLngLat(coords)) {
    throw new AppError(
      400,
      'userCoordinates must be a valid [longitude, latitude] pair',
      'INVALID_COORDINATES'
    );
  }
  return [coords[0], coords[1]];
}

function parseOptionalPickupNote(rawNote) {
  if (rawNote === undefined || rawNote === null) {
    return null;
  }
  if (typeof rawNote !== 'string') {
    throw new AppError(400, 'pickupNote must be a string', 'INVALID_PICKUP_NOTE');
  }
  const trimmed = rawNote.trim();
  if (!trimmed) {
    return null;
  }
  return trimmed.slice(0, 200);
}

function validateLocationInput(location, fieldName) {
  if (!location || typeof location !== 'object') {
    throw new AppError(400, `${fieldName} is required`, 'INVALID_LOCATION');
  }

  if (typeof location.address !== 'string' || !location.address.trim()) {
    throw new AppError(400, `${fieldName}.address is required`, 'INVALID_LOCATION');
  }

  const coords = location.coordinates;
  if (!coords || coords.type !== 'Point' || !isValidLngLat(coords.coordinates)) {
    throw new AppError(
      400,
      `${fieldName}.coordinates must be a GeoJSON Point with [longitude, latitude]`,
      'INVALID_COORDINATES'
    );
  }

  return {
    address: location.address.trim(),
    coordinates: {
      type: 'Point',
      coordinates: [coords.coordinates[0], coords.coordinates[1]],
    },
  };
}

function validateDepartureDate(rawValue) {
  const parsed = new Date(rawValue);
  if (Number.isNaN(parsed.getTime())) {
    throw new AppError(400, 'expectedDeparture must be a valid date', 'INVALID_DATE');
  }
  if (parsed.getTime() < Date.now() - PAST_DEPARTURE_GRACE_MS) {
    throw new AppError(
      400,
      'expectedDeparture cannot be in the past',
      'DEPARTURE_IN_PAST'
    );
  }
  return parsed;
}

function validateIntegerRange(value, fieldName, min, max) {
  if (typeof value !== 'number' || !Number.isInteger(value) || value < min || value > max) {
    throw new AppError(
      400,
      `${fieldName} must be an integer between ${min} and ${max}`,
      'INVALID_NUMBER'
    );
  }
  return value;
}

function parseCreateTravelRequestPayload(body = {}) {
  const pickupLocation = validateLocationInput(body.pickupLocation, 'pickupLocation');
  const destination = validateLocationInput(body.destination, 'destination');
  const expectedDeparture = validateDepartureDate(body.expectedDeparture);

  const passengerCount =
    body.passengerCount !== undefined
      ? validateIntegerRange(body.passengerCount, 'passengerCount', 1, 8)
      : 1;

  const maxWaitingTime =
    body.maxWaitingTime !== undefined
      ? validateIntegerRange(body.maxWaitingTime, 'maxWaitingTime', 0, 720)
      : 30;

  const pickupNote = parseOptionalPickupNote(body.pickupNote);
  const userCoords = parseOptionalUserCoordinates(body.userCoordinates);

  if (userCoords) {
    const distanceMeters = Math.round(
      haversineDistanceMeters(userCoords, pickupLocation.coordinates.coordinates)
    );
    const { hardBlockMeters, hardBlockKm } = getPickupProximityThresholds(expectedDeparture);
    if (distanceMeters > hardBlockMeters) {
      const distanceKm = (distanceMeters / 1000).toFixed(1);
      throw new AppError(
        400,
        `You are ${distanceKm} km away from the selected pickup region (max allowed ${hardBlockKm} km for this start time).`,
        'OUTSIDE_PICKUP_REGION',
        { distanceMeters, hardBlockMeters, hardBlockKm }
      );
    }
  }

  return {
    pickupLocation,
    destination,
    expectedDeparture,
    passengerCount,
    maxWaitingTime,
    pickupNote,
  };
}

function parseUpdateTravelRequestPayload(body = {}) {
  const updates = {};

  if (body.pickupLocation !== undefined) {
    updates.pickupLocation = validateLocationInput(body.pickupLocation, 'pickupLocation');
  }
  if (body.destination !== undefined) {
    updates.destination = validateLocationInput(body.destination, 'destination');
  }
  if (body.expectedDeparture !== undefined) {
    updates.expectedDeparture = validateDepartureDate(body.expectedDeparture);
  }
  if (body.passengerCount !== undefined) {
    updates.passengerCount = validateIntegerRange(body.passengerCount, 'passengerCount', 1, 8);
  }
  if (body.maxWaitingTime !== undefined) {
    updates.maxWaitingTime = validateIntegerRange(body.maxWaitingTime, 'maxWaitingTime', 0, 720);
  }

  if (Object.keys(updates).length === 0) {
    throw new AppError(400, 'At least one updatable field is required', 'EMPTY_UPDATE');
  }

  return updates;
}

module.exports = {
  parseCreateTravelRequestPayload,
  parseUpdateTravelRequestPayload,
};

