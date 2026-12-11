const crypto = require('crypto');
const jwt = require('jsonwebtoken');
const authConfig = require('../config/auth');
const RefreshToken = require('../models/RefreshToken');
const User = require('../models/User');
const AppError = require('../utils/AppError');

function hashToken(rawToken) {
  return crypto.createHash('sha256').update(rawToken).digest('hex');
}

function signGuestToken() {
  const guestId = `guest_${crypto.randomUUID()}`;
  const token = jwt.sign(
    {
      sub: guestId,
      role: 'GUEST',
      type: 'guest',
    },
    authConfig.guestSecret,
    { expiresIn: authConfig.guestTokenTtl }
  );

  return {
    guestId,
    guestToken: token,
    expiresIn: authConfig.guestTokenTtl,
  };
}

function verifyGuestToken(token) {
  const payload = jwt.verify(token, authConfig.guestSecret);
  if (payload.type !== 'guest' || payload.role !== 'GUEST') {
    throw new AppError(401, 'Invalid guest token', 'INVALID_GUEST_TOKEN');
  }
  return payload;
}

function signAccessToken(user) {
  return jwt.sign(
    {
      sub: String(user._id),
      role: 'USER',
      emailVerified: Boolean(user.emailVerified),
      phoneVerified: Boolean(user.phoneVerified),
      type: 'access',
    },
    authConfig.accessSecret,
    { expiresIn: authConfig.accessTokenTtl }
  );
}

function verifyAccessToken(token) {
  const payload = jwt.verify(token, authConfig.accessSecret);
  if (payload.type !== 'access' || payload.role !== 'USER') {
    throw new AppError(401, 'Invalid access token', 'INVALID_ACCESS_TOKEN');
  }
  return payload;
}

async function createRefreshToken(userId) {
  const rawToken = crypto.randomBytes(48).toString('hex');
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(
    Date.now() + authConfig.refreshTokenTtlDays * 24 * 60 * 60 * 1000
  );

  await RefreshToken.create({
    userId,
    tokenHash,
    expiresAt,
  });

  return { refreshToken: rawToken, expiresAt };
}

async function issueAuthTokens(user) {
  const accessToken = signAccessToken(user);
  const { refreshToken, expiresAt: refreshExpiresAt } = await createRefreshToken(user._id);
  return {
    accessToken,
    accessTokenExpiresIn: authConfig.accessTokenTtl,
    refreshToken,
    refreshExpiresAt,
  };
}

async function revokeAllUserTokens(userId) {
  await RefreshToken.updateMany(
    { userId, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
}

async function rotateRefreshToken(rawToken) {
  if (typeof rawToken !== 'string' || !rawToken.trim()) {
    throw new AppError(400, 'refreshToken is required', 'MISSING_REFRESH_TOKEN');
  }

  const tokenHash = hashToken(rawToken.trim());
  const now = new Date();
  const existing = await RefreshToken.findOne({ tokenHash });

  if (!existing) {
    throw new AppError(401, 'Invalid refresh token', 'INVALID_REFRESH_TOKEN');
  }

  if (existing.revokedAt) {
    await revokeAllUserTokens(existing.userId);
    throw new AppError(
      401,
      'Refresh token has already been used. Please sign in again.',
      'REFRESH_TOKEN_REUSED'
    );
  }

  if (existing.expiresAt <= now) {
    throw new AppError(401, 'Refresh token has expired', 'REFRESH_TOKEN_EXPIRED');
  }

  const claimed = await RefreshToken.findOneAndUpdate(
    { _id: existing._id, revokedAt: null },
    { $set: { revokedAt: now } },
    { new: true }
  );

  if (!claimed) {
    await revokeAllUserTokens(existing.userId);
    throw new AppError(401, 'Refresh token is no longer valid', 'REFRESH_TOKEN_REUSED');
  }

  const user = await User.findById(existing.userId).select('+passwordHash');
  if (!user || !user.isActive || (!user.emailVerified && !user.phoneVerified)) {
    throw new AppError(403, 'Account is inactive or unverified', 'ACCOUNT_UNAVAILABLE');
  }

  const tokens = await issueAuthTokens(user);
  return { user, ...tokens };
}

async function revokeRefreshToken(rawToken) {
  if (typeof rawToken !== 'string' || !rawToken.trim()) {
    return false;
  }

  const tokenHash = hashToken(rawToken.trim());
  const result = await RefreshToken.updateOne(
    { tokenHash, revokedAt: null },
    { $set: { revokedAt: new Date() } }
  );
  return result.modifiedCount > 0;
}

module.exports = {
  signGuestToken,
  verifyGuestToken,
  signAccessToken,
  verifyAccessToken,
  createRefreshToken,
  issueAuthTokens,
  rotateRefreshToken,
  revokeRefreshToken,
  revokeAllUserTokens,
};

