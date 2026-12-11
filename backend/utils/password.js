const crypto = require('crypto');
const { promisify } = require('util');
const AppError = require('./AppError');

const scryptAsync = promisify(crypto.scrypt);
const MIN_PASSWORD_LENGTH = 6;
const MAX_PASSWORD_LENGTH = 128;

/**
 * Validates a password and optional confirmation password.
 * @param {unknown} password
 * @param {unknown} confirmPassword
 * @returns {string}
 */
function validatePasswordPair(password, confirmPassword) {
  if (typeof password !== 'string' || password.length < MIN_PASSWORD_LENGTH) {
    throw new AppError(
      400,
      `Password must be at least ${MIN_PASSWORD_LENGTH} characters`,
      'INVALID_PASSWORD'
    );
  }

  if (password.length > MAX_PASSWORD_LENGTH) {
    throw new AppError(
      400,
      `Password cannot exceed ${MAX_PASSWORD_LENGTH} characters`,
      'INVALID_PASSWORD'
    );
  }

  if (confirmPassword !== undefined && password !== confirmPassword) {
    throw new AppError(400, 'Password and confirm password do not match', 'PASSWORD_MISMATCH');
  }

  return password;
}

/**
 * Hashes a password with Node's built-in scrypt and a random 16-byte salt.
 * @param {string} password
 * @returns {Promise<string>}
 */
async function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const derivedKey = await scryptAsync(password, salt, 64);
  return `scrypt:${salt}:${Buffer.from(derivedKey).toString('hex')}`;
}

/**
 * Verifies a plaintext password against a stored scrypt hash.
 * @param {string} password
 * @param {string} storedHash
 * @returns {Promise<boolean>}
 */
async function verifyPassword(password, storedHash) {
  if (typeof password !== 'string' || typeof storedHash !== 'string') {
    return false;
  }

  const parts = storedHash.split(':');
  if (parts.length !== 3 || parts[0] !== 'scrypt') {
    return false;
  }

  const [, salt, expectedHex] = parts;
  if (!salt || !expectedHex) {
    return false;
  }

  const derivedKey = await scryptAsync(password, salt, 64);
  const derivedBuf = Buffer.from(derivedKey);
  const expectedBuf = Buffer.from(expectedHex, 'hex');

  return derivedBuf.length === expectedBuf.length && crypto.timingSafeEqual(derivedBuf, expectedBuf);
}

module.exports = {
  MIN_PASSWORD_LENGTH,
  validatePasswordPair,
  hashPassword,
  verifyPassword,
};
