const isProd = process.env.NODE_ENV === 'production';

function getSecret(envName, devFallback) {
  const value = process.env[envName];
  if (value) {
    return value;
  }
  if (isProd) {
    throw new Error(`Missing required environment variable: ${envName}`);
  }
  return devFallback;
}

module.exports = {
  isProd,
  accessSecret: getSecret('JWT_ACCESS_SECRET', 'dev-rideshare-access-secret'),
  refreshSecret: getSecret('JWT_REFRESH_SECRET', 'dev-rideshare-refresh-secret'),
  guestSecret: getSecret('JWT_GUEST_SECRET', 'dev-rideshare-guest-secret'),
  otpSecret: getSecret('OTP_SECRET', 'dev-rideshare-otp-secret'),
  accessTokenTtl: process.env.ACCESS_TOKEN_TTL || '15m',
  refreshTokenTtlDays: Number(process.env.REFRESH_TOKEN_TTL_DAYS) || 7,
  guestTokenTtl: process.env.GUEST_TOKEN_TTL || '2h',
  otpTtlMinutes: Number(process.env.OTP_TTL_MINUTES) || 5,
  otpMaxAttempts: Number(process.env.OTP_MAX_ATTEMPTS) || 5,
  otpResendCooldownSeconds: Number(process.env.OTP_RESEND_COOLDOWN_SECONDS) || 60,
  otpEchoDev: !isProd && process.env.OTP_ECHO_DEV !== 'false',
};

