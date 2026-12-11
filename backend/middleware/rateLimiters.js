const rateLimit = require('express-rate-limit');

function createRateLimiter({ windowMs, max, code, message }) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    handler: (req, res) => {
      res.status(429).json({
        success: false,
        error: {
          code,
          message,
        },
      });
    },
  });
}

const otpSendLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 5,
  code: 'OTP_RATE_LIMITED',
  message: 'Too many OTP requests. Please try again later.',
});

const otpVerifyLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 10,
  code: 'OTP_VERIFY_RATE_LIMITED',
  message: 'Too many OTP verification attempts. Please try again later.',
});

const authRefreshLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 30,
  code: 'REFRESH_RATE_LIMITED',
  message: 'Too many token refresh requests. Please try again later.',
});

const guestBrowseLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 120,
  code: 'GUEST_RATE_LIMITED',
  message: 'Too many browse requests. Please slow down.',
});

const loginLimiter = createRateLimiter({
  windowMs: 15 * 60 * 1000,
  max: 20,
  code: 'LOGIN_RATE_LIMITED',
  message: 'Too many sign-in attempts. Please try again later.',
});

module.exports = {
  createRateLimiter,
  otpSendLimiter,
  otpVerifyLimiter,
  authRefreshLimiter,
  guestBrowseLimiter,
  loginLimiter,
};

