const AppError = require('./AppError');

const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * Normalizes and validates an email address.
 * @param {unknown} rawEmail
 * @returns {string}
 */
function normalizeEmail(rawEmail) {
  if (typeof rawEmail !== 'string') {
    throw new AppError(400, 'Email address is required', 'INVALID_EMAIL');
  }

  const cleaned = rawEmail.trim().toLowerCase();
  if (!EMAIL_REGEX.test(cleaned)) {
    throw new AppError(400, 'Please provide a valid email address', 'INVALID_EMAIL');
  }

  return cleaned;
}

module.exports = {
  normalizeEmail,
};
