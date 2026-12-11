const crypto = require('crypto');
const authConfig = require('../config/auth');
const OtpChallenge = require('../models/OtpChallenge');
const AppError = require('../utils/AppError');
const { sendEmailOtp, sendSmsOtp } = require('./otpProvider');

function resolveChannelAndTarget(input) {
  if (typeof input === 'string') {
    return { channel: 'phone', target: input };
  }
  const allowedChannels = ['email', 'phone', 'email-reset'];
  const channel = allowedChannels.includes(input?.channel) ? input.channel : 'email';
  const target = input?.target;
  return { channel, target };
}

function isEmailChannel(channel) {
  return channel === 'email' || channel === 'email-reset';
}

function hashOtp(channel, target, otp) {
  return crypto
    .createHmac('sha256', authConfig.otpSecret)
    .update(`${channel}:${target}:${otp}`)
    .digest('hex');
}

function generateOtpCode() {
  return String(crypto.randomInt(100000, 1000000));
}

async function requestOtp(input) {
  const { channel, target } = resolveChannelAndTarget(input);
  const now = new Date();
  const existing = await OtpChallenge.findOne({ channel, target });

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
  const otpHash = hashOtp(channel, target, otp);
  const expiresAt = new Date(now.getTime() + authConfig.otpTtlMinutes * 60 * 1000);

  const updateSet = {
    channel,
    target,
    otpHash,
    attempts: 0,
    lastSentAt: now,
    expiresAt,
  };
  if (channel === 'phone') {
    updateSet.phone = target;
  }

  await OtpChallenge.findOneAndUpdate(
    { channel, target },
    {
      $set: updateSet,
      ...(channel === 'email' ? { $unset: { phone: 1 } } : {}),
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  );

  let delivery;
  try {
    delivery = isEmailChannel(channel)
      ? await sendEmailOtp({
          email: target,
          otp,
          ttlMinutes: authConfig.otpTtlMinutes,
        })
      : await sendSmsOtp({
          phone: target,
          otp,
          ttlMinutes: authConfig.otpTtlMinutes,
        });
  } catch (err) {
    await OtpChallenge.deleteOne({ channel, target }).catch(() => {});
    throw err;
  }

  return {
    channel,
    target,
    expiresAt,
    provider: delivery.provider,
    ...(authConfig.otpEchoDev && delivery.provider === 'dev-mock' ? { devOtp: otp } : {}),
  };
}

async function verifyOtp(inputOrTarget, maybeOtp) {
  let channel;
  let target;
  let otp;

  if (typeof inputOrTarget === 'object' && inputOrTarget !== null) {
    ({ channel, target } = resolveChannelAndTarget(inputOrTarget));
    otp = inputOrTarget.otp;
  } else {
    channel = 'phone';
    target = inputOrTarget;
    otp = maybeOtp;
  }

  if (typeof otp !== 'string' || !/^\d{6}$/.test(otp.trim())) {
    throw new AppError(400, 'OTP must be a 6-digit code', 'INVALID_OTP_FORMAT');
  }

  const challenge = await OtpChallenge.findOne({ channel, target });
  if (!challenge) {
    throw new AppError(
      400,
      `No active OTP found for this ${isEmailChannel(channel) ? 'email address' : 'phone number'}`,
      'OTP_NOT_FOUND'
    );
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
  const providedBuf = Buffer.from(hashOtp(channel, target, otp.trim()), 'hex');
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
