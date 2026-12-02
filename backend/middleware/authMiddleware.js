const User = require('../models/User');
const tokenService = require('../services/tokenService');
const AppError = require('../utils/AppError');

function extractBearerToken(req) {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) {
    return null;
  }
  const token = header.slice(7).trim();
  return token || null;
}

async function authenticateAccessToken(token) {
  let payload;
  try {
    payload = tokenService.verifyAccessToken(token);
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    throw new AppError(401, 'Invalid or expired access token', 'UNAUTHORIZED');
  }

  const user = await User.findById(payload.sub);
  if (!user || !user.isActive) {
    throw new AppError(401, 'User account is unavailable', 'UNAUTHORIZED');
  }

  if (!user.phoneVerified) {
    throw new AppError(
      403,
      'Phone OTP verification is required for this action',
      'PHONE_VERIFICATION_REQUIRED'
    );
  }

  return user;
}

/**
 * Requires a verified user access JWT (rejects guests and unverified accounts).
 */
async function requireVerifiedUser(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new AppError(401, 'Authorization Bearer token is required', 'UNAUTHORIZED');
    }

    const user = await authenticateAccessToken(token);
    req.user = user;
    req.auth = { role: 'USER', userId: String(user._id) };
    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Allows either a verified user access JWT or a signed guest session JWT.
 */
async function allowGuestOrUser(req, res, next) {
  try {
    const token = extractBearerToken(req);
    if (!token) {
      throw new AppError(
        401,
        'Guest or verified user Bearer token is required',
        'AUTH_REQUIRED'
      );
    }

    // Try user access token first; fall back to guest session token.
    try {
      const user = await authenticateAccessToken(token);
      req.user = user;
      req.auth = { role: 'USER', userId: String(user._id) };
      return next();
    } catch (accessError) {
      // If it was a valid access token for a banned/unverified account, don't downgrade to guest
      if (accessError.code === 'PHONE_VERIFICATION_REQUIRED') {
        throw accessError;
      }
    }

    try {
      const guestPayload = tokenService.verifyGuestToken(token);
      req.auth = { role: 'GUEST', guestId: guestPayload.sub };
      return next();
    } catch {
      throw new AppError(401, 'Invalid or expired session token', 'UNAUTHORIZED');
    }
  } catch (error) {
    next(error);
  }
}

module.exports = {
  extractBearerToken,
  requireVerifiedUser,
  allowGuestOrUser,
};

