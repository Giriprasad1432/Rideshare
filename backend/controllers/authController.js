const User = require('../models/User');
const otpService = require('../services/otpService');
const tokenService = require('../services/tokenService');
const { normalizeEmail } = require('../utils/email');
const { normalizePhone, getPhoneLookupCandidates } = require('../utils/phone');
const { validatePasswordPair, hashPassword, verifyPassword } = require('../utils/password');
const AppError = require('../utils/AppError');

function sanitizeUser(user) {
  return {
    id: String(user._id),
    name: user.name ?? null,
    phone: user.phone ?? null,
    phoneVerified: Boolean(user.phoneVerified),
    email: user.email ?? null,
    emailVerified: Boolean(user.emailVerified),
    hasPassword: Boolean(user.passwordHash),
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
  const purpose = typeof req.body?.purpose === 'string' ? req.body.purpose.trim().toLowerCase() : '';

  if (purpose === 'signup' && channel === 'email') {
    const existing = await User.findOne({ email: target }).select('+passwordHash');
    if (
      existing &&
      existing.emailVerified &&
      existing.profileCompleted &&
      existing.phone &&
      existing.passwordHash
    ) {
      throw new AppError(
        409,
        'An account with this email already exists. Please sign in with your password.',
        'EMAIL_ALREADY_REGISTERED'
      );
    }
  }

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
  let user = await User.findOne(query).select('+passwordHash');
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

async function loginWithPassword(req, res) {
  const rawIdentifier =
    req.body?.identifier ?? req.body?.email ?? req.body?.phone ?? '';
  const password = req.body?.password;

  if (typeof rawIdentifier !== 'string' || !rawIdentifier.trim()) {
    throw new AppError(400, 'Email address or mobile number is required', 'MISSING_IDENTIFIER');
  }
  if (typeof password !== 'string' || !password) {
    throw new AppError(400, 'Password is required', 'MISSING_PASSWORD');
  }

  const trimmed = rawIdentifier.trim();
  let user = null;

  if (trimmed.includes('@')) {
    const email = normalizeEmail(trimmed);
    user = await User.findOne({ email }).select('+passwordHash');
  } else {
    const candidates = getPhoneLookupCandidates(trimmed);
    user = await User.findOne({ phone: { $in: candidates } }).select('+passwordHash');
  }

  if (!user) {
    throw new AppError(401, 'Invalid email/mobile number or password', 'INVALID_CREDENTIALS');
  }

  if (!user.isActive) {
    throw new AppError(403, 'User account is disabled', 'ACCOUNT_DISABLED');
  }

  if (!user.passwordHash) {
    throw new AppError(
      400,
      'No password is set for this account yet. Use "Forgot / Set password" with Email OTP to create one.',
      'PASSWORD_NOT_SET'
    );
  }

  const passwordMatches = await verifyPassword(password, user.passwordHash);
  if (!passwordMatches) {
    throw new AppError(401, 'Invalid email/mobile number or password', 'INVALID_CREDENTIALS');
  }

  const tokens = await tokenService.issueAuthTokens(user);

  res.status(200).json({
    success: true,
    data: {
      user: sanitizeUser(user),
      ...tokens,
    },
  });
}

async function sendPasswordResetOtp(req, res) {
  const email = normalizeEmail(req.body?.email);
  const user = await User.findOne({ email });

  if (!user) {
    throw new AppError(
      404,
      'No account found with this email address. Please sign up first.',
      'ACCOUNT_NOT_FOUND'
    );
  }

  if (!user.isActive) {
    throw new AppError(403, 'User account is disabled', 'ACCOUNT_DISABLED');
  }

  const result = await otpService.requestOtp({ channel: 'email-reset', target: email });

  res.status(200).json({
    success: true,
    data: {
      channel: 'email-reset',
      target: email,
      email,
      expiresAt: result.expiresAt,
      provider: result.provider,
      ...(result.devOtp ? { devOtp: result.devOtp } : {}),
    },
  });
}

async function resetPasswordWithOtp(req, res) {
  const email = normalizeEmail(req.body?.email);
  const otp = req.body?.otp;
  const validPassword = validatePasswordPair(req.body?.password, req.body?.confirmPassword);

  await otpService.verifyOtp({ channel: 'email-reset', target: email, otp });

  const user = await User.findOne({ email }).select('+passwordHash');
  if (!user) {
    throw new AppError(404, 'No account found with this email address', 'ACCOUNT_NOT_FOUND');
  }
  if (!user.isActive) {
    throw new AppError(403, 'User account is disabled', 'ACCOUNT_DISABLED');
  }

  user.passwordHash = await hashPassword(validPassword);
  user.emailVerified = true;
  await user.save();

  await tokenService.revokeAllUserTokens(user._id);
  const tokens = await tokenService.issueAuthTokens(user);

  res.status(200).json({
    success: true,
    data: {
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
  const { name, userType, affiliation, email, phone, password, confirmPassword, profileImage } =
    req.body || {};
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

  if (password !== undefined) {
    const validPassword = validatePasswordPair(password, confirmPassword);
    user.passwordHash = await hashPassword(validPassword);
  }

  if (!user.name) {
    throw new AppError(400, 'Name is required to complete signup', 'NAME_REQUIRED');
  }

  if (!user.email || !user.emailVerified) {
    throw new AppError(
      400,
      'Verified email via Email OTP is required to complete signup',
      'EMAIL_VERIFICATION_REQUIRED'
    );
  }

  if (!user.phone) {
    throw new AppError(
      400,
      'Mobile number is required to complete signup',
      'PHONE_REQUIRED'
    );
  }

  if (!user.passwordHash) {
    throw new AppError(400, 'Password is required to complete signup', 'PASSWORD_REQUIRED');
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
  loginWithPassword,
  sendPasswordResetOtp,
  resetPasswordWithOtp,
  sendLinkEmailOtp,
  verifyLinkEmailOtp,
  refresh,
  logout,
  getMe,
  updateProfile,
};
