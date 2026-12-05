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
  if (authConfig.isProd) {
    throw new AppError(
      400,
      'Mobile SMS verification is unavailable right now. Please sign in with your email address.',
      'SMS_OTP_UNAVAILABLE'
    );
  }
  console.info(`[DEV OTP] Phone: ${phone} | Code: ${otp} | Expires in ${ttlMinutes}m`);
  return {
    delivered: true,
    provider: 'dev-mock',
  };
}

function buildOtpEmailContent({ email, otp, ttlMinutes }) {
  return {
    from: authConfig.emailFrom,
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
}

function buildPublicEmailErrorMessage(devHint) {
  if (!authConfig.isProd && devHint) {
    return `Unable to send verification email (${devHint}).`;
  }
  return 'Unable to send verification email right now. Please try again in a moment.';
}

async function sendViaEmailWebhook({ email, otp, ttlMinutes }) {
  const mail = buildOtpEmailContent({ email, otp, ttlMinutes });
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);

  try {
    const response = await fetch(authConfig.emailWebhookUrl, {
      method: 'POST',
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        secret: authConfig.emailWebhookSecret,
        to: mail.to,
        subject: mail.subject,
        text: mail.text,
        html: mail.html,
        fromName: 'Rideshare',
      }),
    });

    const rawText = await response.text().catch(() => '');
    let parsed = null;
    try {
      parsed = JSON.parse(rawText);
    } catch {
      parsed = null;
    }

    if (!response.ok || !parsed || parsed.ok !== true) {
      const reason = parsed?.error || `HTTP ${response.status}`;
      console.error('Email webhook send failed:', reason, rawText.slice(0, 200));
      throw new AppError(
        502,
        buildPublicEmailErrorMessage(`Webhook error: ${reason}`),
        'EMAIL_DELIVERY_FAILED'
      );
    }

    console.info(`[EMAIL OTP] Sent verification email to ${email} via Google Apps Script webhook`);
    return {
      delivered: true,
      provider: 'apps-script',
    };
  } catch (error) {
    if (error instanceof AppError) {
      throw error;
    }
    console.error('Email webhook request failed:', error?.message || error);
    throw new AppError(
      502,
      buildPublicEmailErrorMessage(error?.message || 'Webhook request timed out'),
      'EMAIL_DELIVERY_FAILED'
    );
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Email OTP sender: uses HTTPS webhook (Google Apps Script) when configured (Render-safe),
 * otherwise falls back to Nodemailer SMTP (local dev) or dev console logging.
 */
async function sendEmailOtp({ email, otp, ttlMinutes }) {
  if (authConfig.emailWebhookUrl) {
    return sendViaEmailWebhook({ email, otp, ttlMinutes });
  }

  const transporter = getEmailTransporter();

  if (!transporter) {
    if (authConfig.isProd) {
      throw new AppError(
        500,
        'Verification email service is temporarily unavailable. Please try again later.',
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

  const mailOptions = buildOtpEmailContent({ email, otp, ttlMinutes });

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
    const isCertError =
      error?.code === 'SELF_SIGNED_CERT_IN_CHAIN' ||
      String(error?.message || '').toLowerCase().includes('self-signed certificate');
    const devHint = isCertError
      ? `${error?.message || 'self-signed certificate'} — set SMTP_ALLOW_SELF_SIGNED=true in backend/.env`
      : error?.message || 'check SMTP_USER / SMTP_PASS in backend/.env';
    throw new AppError(
      502,
      buildPublicEmailErrorMessage(devHint),
      'EMAIL_DELIVERY_FAILED'
    );
  }
}

module.exports = {
  sendSmsOtp,
  sendEmailOtp,
};
