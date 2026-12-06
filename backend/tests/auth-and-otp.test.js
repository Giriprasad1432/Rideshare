const { describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');

const User = require('../models/User');
const otpService = require('../services/otpService');
const authController = require('../controllers/authController');

function createMockRes() {
  return {
    statusCode: 200,
    body: null,
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(payload) {
      this.body = payload;
      return this;
    },
  };
}

describe('Mobile-via-Email authController.sendOtp flow', () => {
  it('returns requiresEmailInput=true for unregistered mobile numbers without sending SMS', async () => {
    const findStub = mock.method(User, 'findOne', async () => null);
    const otpStub = mock.method(otpService, 'requestOtp', async () => {
      throw new Error('requestOtp should not run for unregistered phone');
    });

    try {
      const req = { body: { channel: 'phone', phone: '+91 98765 43210' } };
      const res = createMockRes();
      await authController.sendOtp(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.data.registered, false);
      assert.equal(res.body.data.requiresEmailInput, true);
      assert.equal(res.body.data.phone, '+919876543210');
      assert.equal(otpStub.mock.callCount(), 0);
    } finally {
      findStub.mock.restore();
      otpStub.mock.restore();
    }
  });

  it('sends email OTP and returns maskedEmail for registered verified mobile users', async () => {
    const findStub = mock.method(User, 'findOne', async () => ({
      _id: '507f1f77bcf86cd799439011',
      isActive: true,
      email: 'giribabu@gmail.com',
      emailVerified: true,
      phone: '+919876543210',
    }));

    const otpStub = mock.method(otpService, 'requestOtp', async (arg) => {
      assert.equal(arg.channel, 'email');
      assert.equal(arg.target, 'giribabu@gmail.com');
      return {
        expiresAt: new Date(Date.now() + 300000),
        provider: 'apps-script',
      };
    });

    try {
      const req = { body: { channel: 'phone', phone: '+919876543210' } };
      const res = createMockRes();
      await authController.sendOtp(req, res);

      assert.equal(res.statusCode, 200);
      assert.equal(res.body.data.registered, true);
      assert.equal(res.body.data.requiresEmailInput, false);
      assert.equal(res.body.data.deliveryChannel, 'email');
      assert.equal(res.body.data.maskedEmail, 'gi***@gmail.com');
      assert.equal(res.body.data.email, undefined);
      assert.equal(otpStub.mock.callCount(), 1);
    } finally {
      findStub.mock.restore();
      otpStub.mock.restore();
    }
  });
});

