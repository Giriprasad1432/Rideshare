const authConfig = require('../config/auth');
const AppError = require('../utils/AppError');

let cachedTransporter = null;
let cachedTransportKey = '';

function getNodemailer() {
  try {
    return require('nodemailer');
  } catch {
    return null;
  }
}

function buildTransporter({ host, port, secure, user, pass, allowSelfSigned = false }) {
  const nodemailer = getNodemailer();
  if (!nodemailer || !host || !user || !pass) {
    return null;
  }

  return nodemailer.createTransport({
    host,
    port,
    secure,
    auth: {
      user,
      pass,
    },
    ...(allowSelfSigned ? { tls: { rejectUnauthorized: false } } : {}),
    connectionTimeout: 10000,
    greetingTimeout: 10000,
    socketTimeout: 15000,
  });
}

function getEmailTransporter() {
  const { host, port, secure, user, pass, allowSelfSigned } = authConfig.smtp;
  if (!host || !user || !pass) {
    return null;
  }

  const transportKey = `${host}:${port}:${secure}:${user}:${allowSelfSigned}`;
  if (!cachedTransporter || cachedTransportKey !== transportKey) {
    cachedTransporter = buildTransporter({ host, port, secure, user, pass, allowSelfSigned });
    cachedTransportKey = transportKey;
  }

  return cachedTransporter;
}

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

/**
 * Email OTP sender via Nodemailer SMTP (e.g. Gmail App Password).
 * Falls back to dev console logging when SMTP credentials or nodemailer are not yet configured.
 */
async function sendEmailOtp({ email, otp, ttlMinutes }) {
  const transporter = getEmailTransporter();

  if (!transporter) {
    if (authConfig.isProd) {
      throw new AppError(
        500,
        'Email OTP delivery is not configured on the server',
        'EMAIL_PROVIDER_NOT_CONFIGURED'
      );
    }
    const reason = getNodemailer()
      ? 'SMTP credentials not set'
      : 'nodemailer not installed yet';
    console.info(
      `[DEV EMAIL OTP] (${reason}) Email: ${email} | Code: ${otp} | Expires in ${ttlMinutes}m`
    );
    return {
      delivered: true,
      provider: 'dev-mock',
    };
  }

  const mailOptions = {
    from: authConfig.smtp.from,
    to: email,
    subject: `${otp} is your Rideshare verification code`,
    text: `Your Rideshare verification code is ${otp}. It expires in ${ttlMinutes} minutes. Do not share this code with anyone.`,
    html: `
      <div style="font-family:Arial,sans-serif;max-width:460px;margin:0 auto;padding:24px;color:#0b1f16;">
        <h2 style="margin:0 0 8px;font-size:20px;">Verify your Rideshare email</h2>
        <p style="margin:0 0 18px;font-size:14px;color:#475569;">
          Use the 6-digit code below to finish signing in. It expires in ${ttlMinutes} minutes.
        </p>
        <div style="background:#f2f7f4;border:1px solid #bbf7d0;border-radius:12px;padding:16px;text-align:center;font-size:28px;font-weight:700;letter-spacing:6px;color:#059669;">
          ${otp}
        </div>
        <p style="margin:18px 0 0;font-size:12px;color:#64748b;">
          If you did not request this code, you can ignore this email.
        </p>
      </div>
    `,
  };

  try {
    await transporter.sendMail(mailOptions);
    console.info(`[EMAIL OTP] Sent verification email to ${email} via ${authConfig.smtp.host}`);
    return {
      delivered: true,
      provider: 'smtp',
    };
  } catch (error) {
    const isConnectionError = ['ETIMEDOUT', 'ECONNREFUSED', 'ESOCKET', 'ENETUNREACH'].includes(
      error?.code
    );
    if (
      isConnectionError &&
      authConfig.smtp.host === 'smtp.gmail.com' &&
      authConfig.smtp.port === 587
    ) {
      try {
        const sslTransporter = buildTransporter({
          host: 'smtp.gmail.com',
          port: 465,
          secure: true,
          user: authConfig.smtp.user,
          pass: authConfig.smtp.pass,
          allowSelfSigned: authConfig.smtp.allowSelfSigned,
        });
        await sslTransporter.sendMail(mailOptions);
        cachedTransporter = sslTransporter;
        cachedTransportKey = `smtp.gmail.com:465:true:${authConfig.smtp.user}:${authConfig.smtp.allowSelfSigned}`;
        console.info(`[EMAIL OTP] Sent verification email to ${email} via smtp.gmail.com:465`);
        return {
          delivered: true,
          provider: 'smtp',
        };
      } catch (retryError) {
        error = retryError;
      }
    }

    console.error('SMTP email send failed:', error?.code || '', error?.message || error);
    const detail = !authConfig.isProd && error?.message ? ` (${error.message})` : '';
    const isCertError =
      error?.code === 'SELF_SIGNED_CERT_IN_CHAIN' ||
      String(error?.message || '').toLowerCase().includes('self-signed certificate');
    const hint = isCertError
      ? 'Set SMTP_ALLOW_SELF_SIGNED=true in backend/.env (or trust your proxy/antivirus root CA via NODE_EXTRA_CA_CERTS).'
      : 'Check SMTP_USER / SMTP_PASS in backend/.env.';
    throw new AppError(
      502,
      `Failed to send verification email${detail}. ${hint}`,
      'EMAIL_DELIVERY_FAILED'
    );
  }
}

module.exports = {
  sendSmsOtp,
  sendEmailOtp,
};
