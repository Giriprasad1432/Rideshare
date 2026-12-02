const crypto = require('crypto');
const authConfig = require('../config/auth');
const OtpChallenge = require('../models/OtpChallenge');
const AppError = require('../utils/AppError');
const { sendSmsOtp } = require('./otpProvider');

function hashOtp(phone, otp) {
  return crypto
    .createHmac('sha256', authConfig.otpSecret)
    .update(`${phone}:${otp}`)
    .digest('hex');
}

function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

async function requestOtp(phone) {
  const now = new Date();
  const existing = await OtpChallenge.findOne({ phone });

  if (existing && existing.expiresAt > now) {
    const elapsedMs = now.getTime() - existing.lastSentAt.getTime();
    const cooldownMs = authConfig.otpResendCooldownSeconds * 1000;
    if (elapsedMs < cooldownMs) {
      const retryAfterSeconds = Math.ceil((cooldownMs - elapsedMs) / 1000);
      throw new AppError(
        429,
        `Please wait ${retryAfterSeconds}s before requesting another OTP`,
        'OTP_COOLDOWN',
        { retryAfterSeconds }
      );
    }
  }

  const otp = generateOtpCode();
  const otpHash = hashOtp(phone, otp);
  const expiresAt = new Date(now.getTime() + authConfig.otpTtlMinutes * 60 * 1000);

  await OtpChallenge.findOneAndUpdate(
    { phone },
    {
      $set: {
        phone,
        otpHash,
        attempts: 0,
        lastSentAt: now,
        expiresAt,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  const delivery = await sendSmsOtp({
    phone,
    otp,
    ttlMinutes: authConfig.otpTtlMinutes,
  });

  return {
    expiresAt,
    provider: delivery.provider,
    ...(authConfig.otpEchoDev ? { devOtp: otp } : {}),
  };
}

async function verifyOtp(phone, otp) {
  if (typeof otp !== 'string' || !/^\d{6}$/.test(otp.trim())) {
    throw new AppError(400, 'OTP must be a 6-digit code', 'INVALID_OTP_FORMAT');
  }

  const challenge = await OtpChallenge.findOne({ phone });
  if (!challenge) {
    throw new AppError(400, 'No active OTP found for this phone number', 'OTP_NOT_FOUND');
  }

  const now = new Date();
  if (challenge.expiresAt <= now) {
    await OtpChallenge.deleteOne({ _id: challenge._id });
    throw new AppError(400, 'OTP has expired. Please request a new one.', 'OTP_EXPIRED');
  }

  if (challenge.attempts >= authConfig.otpMaxAttempts) {
    await OtpChallenge.deleteOne({ _id: challenge._id });
    throw new AppError(
      429,
      'Too many failed OTP attempts. Please request a new OTP.',
      'OTP_MAX_ATTEMPTS'
    );
  }

  const expectedBuf = Buffer.from(challenge.otpHash, 'hex');
  const providedBuf = Buffer.from(hashOtp(phone, otp.trim()), 'hex');
  const isMatch =
    expectedBuf.length === providedBuf.length && crypto.timingSafeEqual(expectedBuf, providedBuf);

  if (!isMatch) {
    const updated = await OtpChallenge.findByIdAndUpdate(
      challenge._id,
      { $inc: { attempts: 1 } },
      { new: true }
    );
    const remaining = Math.max(0, authConfig.otpMaxAttempts - (updated?.attempts ?? 0));
    throw new AppError(401, 'Invalid OTP code', 'OTP_MISMATCH', {
      remainingAttempts: remaining,
    });
  }

  await OtpChallenge.deleteOne({ _id: challenge._id });
  return true;
}

module.exports = {
  requestOtp,
  verifyOtp,
};

