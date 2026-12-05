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

/**
 * Masks an email address for safe UI hints (e.g. "gi***@gmail.com").
 * @param {string} rawEmail
 * @returns {string}
 */
function maskEmail(rawEmail) {
  if (typeof rawEmail !== 'string' || !rawEmail.includes('@')) {
    return '';
  }
  const [local, domain] = rawEmail.trim().split('@');
  if (!local || !domain) return '';
  const visible = local.length <= 2 ? local.slice(0, 1) : local.slice(0, 2);
  return `${visible}***@${domain}`;
}

module.exports = {
  normalizeEmail,
  maskEmail,
};
