const AppError = require('./AppError');

const PHONE_REGEX = /^\+?[1-9]\d{6,14}$/;

/**
 * Strips formatting characters and validates a phone number.
 * @param {unknown} rawPhone
 * @returns {string}
 */
function normalizePhone(rawPhone) {
  if (typeof rawPhone !== 'string') {
    throw new AppError(400, 'Phone number is required', 'INVALID_PHONE');
  }

  const cleaned = rawPhone.replace(/[\s\-().]/g, '').trim();
  if (!PHONE_REGEX.test(cleaned)) {
    throw new AppError(
      400,
      'Phone number must be 7 to 15 digits (optionally prefixed with +)',
      'INVALID_PHONE'
    );
  }

  return cleaned;
}

module.exports = {
  normalizePhone,
};

