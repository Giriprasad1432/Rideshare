const AppError = require('./AppError');

const PHONE_REGEX = /^\+?[1-9]\d{6,14}$/;
const INDIA_TEN_DIGIT_REGEX = /^[1-9]\d{9}$/;
const INDIA_LOCAL_ZERO_REGEX = /^0[1-9]\d{9}$/;
const INDIA_NO_PLUS_REGEX = /^91[1-9]\d{9}$/;

/**
 * Strips formatting characters, defaults 10-digit numbers to India (+91), and validates.
 * @param {unknown} rawPhone
 * @returns {string}
 */
function normalizePhone(rawPhone) {
  if (typeof rawPhone !== 'string') {
    throw new AppError(400, 'Mobile number is required', 'INVALID_PHONE');
  }

  let cleaned = rawPhone.replace(/[\s\-().]/g, '').trim();

  if (INDIA_LOCAL_ZERO_REGEX.test(cleaned)) {
    cleaned = `+91${cleaned.slice(1)}`;
  } else if (INDIA_TEN_DIGIT_REGEX.test(cleaned)) {
    cleaned = `+91${cleaned}`;
  } else if (INDIA_NO_PLUS_REGEX.test(cleaned)) {
    cleaned = `+${cleaned}`;
  }

  if (!PHONE_REGEX.test(cleaned)) {
    throw new AppError(
      400,
      'Enter a valid 10-digit mobile number (India +91 default) or include country code',
      'INVALID_PHONE'
    );
  }

  return cleaned;
}

/**
 * Returns normalized + legacy bare variants for sign-in lookup.
 * @param {unknown} rawPhone
 * @returns {string[]}
 */
function getPhoneLookupCandidates(rawPhone) {
  const normalized = normalizePhone(rawPhone);
  const candidates = new Set([normalized]);
  if (normalized.startsWith('+91') && normalized.length === 13) {
    candidates.add(normalized.slice(3));
    candidates.add(normalized.slice(1));
  }
  return Array.from(candidates);
}

module.exports = {
  normalizePhone,
  getPhoneLookupCandidates,
};
