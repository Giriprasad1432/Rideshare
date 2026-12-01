const { Schema } = require('mongoose');

/**
 * Validates that coordinates are a GeoJSON [longitude, latitude] pair.
 * @param {unknown} coords
 * @returns {boolean}
 */
function isValidLngLat(coords) {
  if (!Array.isArray(coords) || coords.length !== 2) {
    return false;
  }

  const [lng, lat] = coords;
  return (
    typeof lng === 'number' &&
    typeof lat === 'number' &&
    Number.isFinite(lng) &&
    Number.isFinite(lat) &&
    lng >= -180 &&
    lng <= 180 &&
    lat >= -90 &&
    lat <= 90
  );
}

const geoPointSchema = new Schema(
  {
    type: {
      type: String,
      enum: ['Point'],
      default: 'Point',
      required: true,
    },
    coordinates: {
      type: [Number],
      required: [true, 'GeoJSON [longitude, latitude] coordinates are required'],
      validate: {
        validator: isValidLngLat,
        message: 'Coordinates must be [longitude, latitude] with valid bounds',
      },
    },
  },
  { _id: false }
);

const locationSchema = new Schema(
  {
    address: {
      type: String,
      required: [true, 'Location address is required'],
      trim: true,
    },
    coordinates: {
      type: geoPointSchema,
      required: [true, 'Location coordinates are required'],
    },
  },
  { _id: false }
);

module.exports = {
  isValidLngLat,
  geoPointSchema,
  locationSchema,
};

