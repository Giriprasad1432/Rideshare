const User = require('../models/User');
const otpService = require('../services/otpService');
const tokenService = require('../services/tokenService');
const { normalizeEmail } = require('../utils/email');
const { normalizePhone } = require('../utils/phone');
const AppError = require('../utils/AppError');

function sanitizeUser(user) {
  return {
    id: String(user._id),
    name: user.name ?? null,
    phone: user.phone ?? null,
    phoneVerified: Boolean(user.phoneVerified),
    email: user.email ?? null,
    emailVerified: Boolean(user.emailVerified),
    profileImage: user.profileImage ?? null,
    userType: user.userType,
    affiliation: user.affiliation ?? null,
    profileCompleted: Boolean(user.profileCompleted),
    createdAt: user.createdAt,
  };
}

function resolveOtpChannelAndTarget(body = {}) {
  const requestedChannel = typeof body.channel === 'string' ? body.channel.trim().toLowerCase() : '';
  const hasEmail = typeof body.email === 'string' && body.email.trim().length > 0;
  const hasPhone = typeof body.phone === 'string' && body.phone.trim().length > 0;

  if (requestedChannel === 'email' || (!requestedChannel && hasEmail && !hasPhone)) {
    return { channel: 'email', target: normalizeEmail(body.email) };
  }

  if (requestedChannel === 'phone' || hasPhone) {
    return { channel: 'phone', target: normalizePhone(body.phone) };
  }

  throw new AppError(400, 'Email address or phone number is required', 'MISSING_OTP_TARGET');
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
  const { channel, target } = resolveOtpChannelAndTarget(req.body);
  const result = await otpService.requestOtp({ channel, target });

  res.status(200).json({
    success: true,
    data: {
      channel,
      target,
      ...(channel === 'email' ? { email: target } : { phone: target }),
      expiresAt: result.expiresAt,
      provider: result.provider,
      ...(result.devOtp ? { devOtp: result.devOtp } : {}),
    },
  });
}

async function verifyOtp(req, res) {
  const { channel, target } = resolveOtpChannelAndTarget(req.body);
  const otp = req.body?.otp;

  await otpService.verifyOtp({ channel, target, otp });

  const query = channel === 'email' ? { email: target } : { phone: target };
  let user = await User.findOne(query);
  let isNewUser = false;

  if (!user) {
    isNewUser = true;
    user = await User.create({
      ...(channel === 'email'
        ? { email: target, emailVerified: true }
        : { phone: target, phoneVerified: true }),
      profileCompleted: false,
    });
  } else {
    if (!user.isActive) {
      throw new AppError(403, 'User account is disabled', 'ACCOUNT_DISABLED');
    }
    if (channel === 'email' && !user.emailVerified) {
      user.emailVerified = true;
      await user.save();
    } else if (channel === 'phone' && !user.phoneVerified) {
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

async function sendLinkEmailOtp(req, res) {
  const email = normalizeEmail(req.body?.email);
  const existingOwner = await User.findOne({ email, _id: { $ne: req.user._id } });
  if (existingOwner) {
    throw new AppError(
      409,
      'This email address is already linked to another account',
      'EMAIL_IN_USE'
    );
  }

  const result = await otpService.requestOtp({ channel: 'email', target: email });

  res.status(200).json({
    success: true,
    data: {
      channel: 'email',
      target: email,
      email,
      expiresAt: result.expiresAt,
      provider: result.provider,
      ...(result.devOtp ? { devOtp: result.devOtp } : {}),
    },
  });
}

async function verifyLinkEmailOtp(req, res) {
  const email = normalizeEmail(req.body?.email);
  const otp = req.body?.otp;

  await otpService.verifyOtp({ channel: 'email', target: email, otp });

  const existingOwner = await User.findOne({ email, _id: { $ne: req.user._id } });
  if (existingOwner) {
    throw new AppError(
      409,
      'This email address is already linked to another account',
      'EMAIL_IN_USE'
    );
  }

  req.user.email = email;
  req.user.emailVerified = true;
  await req.user.save();

  res.status(200).json({
    success: true,
    data: {
      user: sanitizeUser(req.user),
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
  const { name, userType, affiliation, email, phone, profileImage } = req.body || {};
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
    user.affiliation =
      typeof affiliation === 'string' && affiliation.trim() ? affiliation.trim() : null;
  }

  if (profileImage !== undefined) {
    user.profileImage =
      typeof profileImage === 'string' && profileImage.trim() ? profileImage.trim() : null;
  }

  if (phone !== undefined) {
    if (phone === null || (typeof phone === 'string' && !phone.trim())) {
      throw new AppError(400, 'Mobile number is required', 'PHONE_REQUIRED');
    }
    const normalizedPhone = normalizePhone(phone);
    const phoneOwner = await User.findOne({ phone: normalizedPhone, _id: { $ne: user._id } });
    if (phoneOwner) {
      throw new AppError(
        409,
        'This mobile number is already registered with another account',
        'PHONE_IN_USE'
      );
    }
    if (normalizedPhone !== user.phone) {
      user.phone = normalizedPhone;
      user.phoneVerified = false;
    }
  }

  if (email !== undefined) {
    if (email === null || (typeof email === 'string' && !email.trim())) {
      if (user.emailVerified) {
        throw new AppError(400, 'Verified email cannot be removed', 'EMAIL_REQUIRED');
      }
      user.email = undefined;
    } else {
      const normalizedEmail = normalizeEmail(email);
      if (normalizedEmail !== user.email) {
        throw new AppError(
          400,
          'Please verify a new email address with Email OTP before changing it',
          'EMAIL_OTP_REQUIRED'
        );
      }
    }
  }

  if (!user.name) {
    throw new AppError(400, 'Name is required to complete profile setup', 'NAME_REQUIRED');
  }

  if (!user.email || !user.emailVerified) {
    throw new AppError(
      400,
      'Verified email via Email OTP is required to complete profile setup',
      'EMAIL_VERIFICATION_REQUIRED'
    );
  }

  if (!user.phone) {
    throw new AppError(
      400,
      'Mobile number is required to complete profile setup',
      'PHONE_REQUIRED'
    );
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
  sendLinkEmailOtp,
  verifyLinkEmailOtp,
  refresh,
  logout,
  getMe,
  updateProfile,
};
