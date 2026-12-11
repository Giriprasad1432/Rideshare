const { describe, it } = require('node:test');
const assert = require('node:assert/strict');
const mongoose = require('mongoose');

const TravelGroup = require('../models/TravelGroup');
const ConnectionRequest = require('../models/ConnectionRequest');
const { normalizeEmail, maskEmail } = require('../utils/email');
const { normalizePhone } = require('../utils/phone');
const { parseCorsOrigins, resolveTrustProxy } = require('../config/network');
const {
  setIO,
  userRoom,
  groupRoom,
  leaveUserFromGroupRoom,
} = require('../socket/emitter');
const {
  haversineDistanceMeters,
  windowsOverlap,
  computeCompatibilityScore,
  getPickupProximityThresholds,
} = require('../utils/geo');

describe('TravelGroup instance methods & validation', () => {
  it('isActiveMember matches both unpopulated ObjectIds and populated user objects', () => {
    const userA = new mongoose.Types.ObjectId();
    const userB = new mongoose.Types.ObjectId();
    const userC = new mongoose.Types.ObjectId();

    const group = new TravelGroup({
      createdBy: userA,
      pickupLocation: {
        address: 'Bus Stand',
        coordinates: { type: 'Point', coordinates: [83.4017, 18.1124] },
      },
      destination: {
        address: 'JNTU-GV',
        coordinates: { type: 'Point', coordinates: [83.375, 18.151] },
      },
      expectedDeparture: new Date(Date.now() + 30 * 60000),
      matchingWindowEndsAt: new Date(Date.now() + 60 * 60000),
      members: [
        { userId: userA, passengerCount: 1, status: 'ACTIVE' },
        { userId: userB, passengerCount: 2, status: 'LEFT' },
      ],
    });

    assert.equal(group.isActiveMember(userA), true);
    assert.equal(group.isActiveMember(String(userA)), true);
    assert.equal(group.isActiveMember(userB), false);
    assert.equal(group.isActiveMember(userC), false);

    // Simulate .populate('members.userId', 'name userType affiliation')
    group.members[0].set('userId', { _id: userA, name: 'Giri' }, { strict: false });
    assert.equal(group.isActiveMember(userA), true);
    assert.equal(group.isActiveMember(String(userA)), true);
    assert.equal(group.isActiveMember(userC), false);
  });

  it('hasCapacityFor counts only ACTIVE members seats', () => {
    const userA = new mongoose.Types.ObjectId();
    const userB = new mongoose.Types.ObjectId();

    const group = new TravelGroup({
      createdBy: userA,
      maxMembers: 4,
      pickupLocation: {
        address: 'Pickup',
        coordinates: { type: 'Point', coordinates: [83.4017, 18.1124] },
      },
      destination: {
        address: 'Drop',
        coordinates: { type: 'Point', coordinates: [83.375, 18.151] },
      },
      expectedDeparture: new Date(Date.now() + 30 * 60000),
      matchingWindowEndsAt: new Date(Date.now() + 60 * 60000),
      members: [
        { userId: userA, passengerCount: 3, status: 'ACTIVE' },
        { userId: userB, passengerCount: 2, status: 'LEFT' },
      ],
    });

    assert.equal(group.activePassengerCount, 3);
    assert.equal(group.hasCapacityFor(1), true);
    assert.equal(group.hasCapacityFor(2), false);
  });
});

describe('Email & Phone normalization utilities', () => {
  it('normalizes and masks emails cleanly', () => {
    assert.equal(normalizeEmail('  GiriBabu@Gmail.COM '), 'giribabu@gmail.com');
    assert.equal(maskEmail('giribabu@gmail.com'), 'gi***@gmail.com');
    assert.equal(maskEmail('ab@gmail.com'), 'a***@gmail.com');
    assert.throws(() => normalizeEmail('not-an-email'), /valid email/i);
  });

  it('normalizes valid phone numbers and rejects invalid formats', () => {
    assert.equal(normalizePhone('+91 98765-43210'), '+919876543210');
    assert.throws(() => normalizePhone('123'), /7 to 15 digits/i);
  });
});

describe('Network CORS & reverse proxy helpers', () => {
  it('parses comma-separated origins and strips trailing slashes', () => {
    const origins = parseCorsOrigins('https://app.vercel.app/, https://www.app.com/ ');
    assert.deepEqual(origins, ['https://app.vercel.app', 'https://www.app.com']);
    assert.deepEqual(parseCorsOrigins(''), ['http://localhost:5173']);
  });

  it('resolves TRUST_PROXY explicitly and defaults by environment', () => {
    assert.equal(resolveTrustProxy('1'), 1);
    assert.equal(resolveTrustProxy('2'), 2);
    assert.equal(resolveTrustProxy('true'), true);
    assert.equal(resolveTrustProxy('false'), false);
  });

  it('leaveUserFromGroupRoom removes all user sockets from the left group room', () => {
    const calls = [];
    const mockIO = {
      in(room) {
        calls.push({ inRoom: room });
        return {
          socketsLeave(leftRoom) {
            calls.push({ leftRoom });
          },
        };
      },
    };
    setIO(mockIO);
    try {
      leaveUserFromGroupRoom('user123', 'group456');
      assert.deepEqual(calls, [
        { inRoom: userRoom('user123') },
        { leftRoom: groupRoom('group456') },
      ]);
    } finally {
      setIO(null);
    }
  });
});

describe('Geo & matching calculations', () => {
  it('calculates distance, departure overlap, and compatibility scores', () => {
    const samePointMeters = haversineDistanceMeters([83.4017, 18.1124], [83.4017, 18.1124]);
    assert.equal(samePointMeters, 0);

    const nearbyMeters = haversineDistanceMeters([83.4017, 18.1124], [83.405, 18.115]);
    assert.ok(nearbyMeters > 300 && nearbyMeters < 700);

    const t0 = new Date('2026-12-06T10:00:00Z');
    const winA = { start: t0, end: new Date('2026-12-06T10:30:00Z') };
    const winB = { start: new Date('2026-12-06T10:20:00Z'), end: new Date('2026-12-06T10:50:00Z') };
    const winC = { start: new Date('2026-12-06T11:00:00Z'), end: new Date('2026-12-06T11:30:00Z') };
    assert.equal(windowsOverlap(winA, winB), true);
    assert.equal(windowsOverlap(winA, winC), false);

    assert.equal(
      computeCompatibilityScore({
        pickupDistanceMeters: 0,
        destinationDistanceMeters: 0,
        departureDiffMinutes: 0,
        maxPickupMeters: 1000,
        maxDestinationMeters: 2000,
      }),
      100
    );

    const thresh = getPickupProximityThresholds(new Date(Date.now() + 60 * 60000));
    assert.ok(thresh.softWarnKm >= 2 && thresh.hardBlockKm >= thresh.softWarnKm);
  });
});

describe('ConnectionRequest acceptance tracking', () => {
  it('tracks individual side acceptance and timestamps cleanly', () => {
    const conn = new ConnectionRequest({
      connectionType: 'REQUEST_TO_GROUP',
      travelGroupId: new mongoose.Types.ObjectId(),
      requesterId: new mongoose.Types.ObjectId(),
      travelRequestId: new mongoose.Types.ObjectId(),
      direction: 'MATCH_SUGGESTION',
      expiresAt: new Date(Date.now() + 30 * 60000),
    });

    assert.equal(conn.requesterAccepted, false);
    assert.equal(conn.groupAccepted, false);
    assert.equal(conn.isMutuallyAccepted(), false);

    conn.requesterAccepted = true;
    conn.requesterAcceptedAt = new Date();
    assert.equal(conn.isMutuallyAccepted(), false);

    conn.groupAccepted = true;
    conn.groupAcceptedAt = new Date();
    assert.equal(conn.isMutuallyAccepted(), true);
  });
});

