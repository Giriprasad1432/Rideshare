/**
 * Provider-agnostic SMS OTP sender.
 * Replace this implementation with Twilio / MSG91 / Fast2SMS when ready for production.
 */
async function sendSmsOtp({ phone, otp, ttlMinutes }) {
  console.info(`[DEV OTP] Phone: ${phone} | Code: ${otp} | Expires in ${ttlMinutes}m`);
  return {
    delivered: true,
    provider: 'dev-mock',
  };
}

module.exports = {
  sendSmsOtp,
};

