const User = require('../models/User');
const otpService = require('../services/otpService');
const tokenService = require('../services/tokenService');
const { normalizePhone } = require('../utils/phone');
const AppError = require('../utils/AppError');

function sanitizeUser(user) {
  return {
    id: String(user._id),
    name: user.name ?? null,
    phone: user.phone,
    phoneVerified: Boolean(user.phoneVerified),
    email: user.email ?? null,
    profileImage: user.profileImage ?? null,
    userType: user.userType,
    affiliation: user.affiliation ?? null,
    profileCompleted: Boolean(user.profileCompleted),
    createdAt: user.createdAt,
  };
}

function issueGuestSession(req, res) {
  const session = tokenService.signGuestToken();
  res.status(201).json({
    success: true,
    data: {
      role: 'GUEST',
      ...session,
    },
  });
}

async function sendOtp(req, res) {
  const phone = normalizePhone(req.body?.phone);
  const result = await otpService.requestOtp(phone);

  res.status(200).json({
    success: true,
    data: {
      phone,
      expiresAt: result.expiresAt,
      provider: result.provider,
      ...(result.devOtp ? { devOtp: result.devOtp } : {}),
    },
  });
}

async function verifyOtp(req, res) {
  const phone = normalizePhone(req.body?.phone);
  const otp = req.body?.otp;

  await otpService.verifyOtp(phone, otp);

  let user = await User.findOne({ phone });
  let isNewUser = false;

  if (!user) {
    isNewUser = true;
    user = await User.create({
      phone,
      phoneVerified: true,
      profileCompleted: false,
    });
  } else {
    if (!user.isActive) {
      throw new AppError(403, 'User account is disabled', 'ACCOUNT_DISABLED');
    }
    if (!user.phoneVerified) {
      user.phoneVerified = true;
      await user.save();
    }
  }

  const tokens = await tokenService.issueAuthTokens(user);

  res.status(200).json({
    success: true,
    data: {
      isNewUser,
      user: sanitizeUser(user),
      ...tokens,
    },
  });
}

async function refresh(req, res) {
  const result = await tokenService.rotateRefreshToken(req.body?.refreshToken);

  res.status(200).json({
    success: true,
    data: {
      user: sanitizeUser(result.user),
      accessToken: result.accessToken,
      accessTokenExpiresIn: result.accessTokenExpiresIn,
      refreshToken: result.refreshToken,
      refreshExpiresAt: result.refreshExpiresAt,
    },
  });
}

async function logout(req, res) {
  await tokenService.revokeRefreshToken(req.body?.refreshToken);

  res.status(200).json({
    success: true,
    data: {
      loggedOut: true,
    },
  });
}

function getMe(req, res) {
  res.status(200).json({
    success: true,
    data: {
      user: sanitizeUser(req.user),
    },
  });
}

async function updateProfile(req, res) {
  const { name, userType, affiliation, email, profileImage } = req.body || {};
  const user = req.user;

  if (name !== undefined) {
    if (typeof name !== 'string' || name.trim().length < 2) {
      throw new AppError(400, 'Name must be at least 2 characters', 'INVALID_NAME');
    }
    user.name = name.trim();
  }

  if (userType !== undefined) {
    user.userType = userType;
  }

  if (affiliation !== undefined) {
    user.affiliation = typeof affiliation === 'string' && affiliation.trim()
      ? affiliation.trim()
      : null;
  }

  if (profileImage !== undefined) {
    user.profileImage = typeof profileImage === 'string' && profileImage.trim()
      ? profileImage.trim()
      : null;
  }

  if (email !== undefined) {
    if (email === null || (typeof email === 'string' && !email.trim())) {
      user.email = undefined;
    } else if (typeof email === 'string') {
      user.email = email.trim().toLowerCase();
    } else {
      throw new AppError(400, 'Invalid email value', 'INVALID_EMAIL');
    }
  }

  if (!user.name) {
    throw new AppError(400, 'Name is required to complete profile setup', 'NAME_REQUIRED');
  }

  user.profileCompleted = true;
  await user.save();

  res.status(200).json({
    success: true,
    data: {
      user: sanitizeUser(user),
    },
  });
}

module.exports = {
  issueGuestSession,
  sendOtp,
  verifyOtp,
  refresh,
  logout,
  getMe,
  updateProfile,
};

