const express = require('express');
const authController = require('../controllers/authController');
const { requireVerifiedUser } = require('../middleware/authMiddleware');
const {
  otpSendLimiter,
  otpVerifyLimiter,
  authRefreshLimiter,
  guestBrowseLimiter,
  loginLimiter,
} = require('../middleware/rateLimiters');

const router = express.Router();

router.post('/guest', guestBrowseLimiter, authController.issueGuestSession);
router.post('/login', loginLimiter, authController.loginWithPassword);
router.post('/send-otp', otpSendLimiter, authController.sendOtp);
router.post('/verify-otp', otpVerifyLimiter, authController.verifyOtp);
router.post('/password/send-otp', otpSendLimiter, authController.sendPasswordResetOtp);
router.post('/password/reset', otpVerifyLimiter, authController.resetPasswordWithOtp);
router.post('/email/send-otp', requireVerifiedUser, otpSendLimiter, authController.sendLinkEmailOtp);
router.post('/email/verify-otp', requireVerifiedUser, otpVerifyLimiter, authController.verifyLinkEmailOtp);
router.post('/refresh', authRefreshLimiter, authController.refresh);
router.post('/logout', authController.logout);

router.get('/me', requireVerifiedUser, authController.getMe);
router.patch('/profile', requireVerifiedUser, authController.updateProfile);

module.exports = router;
