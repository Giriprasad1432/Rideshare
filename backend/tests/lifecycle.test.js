const { describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');

const mongoose = require('mongoose');
const TravelGroup = require('../models/TravelGroup');
const TravelRequest = require('../models/TravelRequest');
const ConnectionRequest = require('../models/ConnectionRequest');
const Journey = require('../models/Journey');
const Message = require('../models/Message');
const User = require('../models/User');
const emitter = require('../socket/emitter');
const lifecycleService = require('../services/lifecycleService');

function createFakeIo() {
  const emitted = [];
  const leftRooms = [];

  return {
    emitted,
    leftRooms,
    to(room) {
      return {
        emit(event, payload) {
          emitted.push({ room, event, payload });
        },
      };
    },
    in(room) {
      return {
        socketsLeave(targetRoom) {
          leftRooms.push({ fromRoom: room, leftRoom: targetRoom });
        },
      };
    },
  };
}

describe('lifecycleService authoritative lifecycle management', () => {
  it('expires solo unmatched FORMING group 30m after departure window and sets 1h cleanupAt', async () => {
    const now = new Date('2026-12-12T10:00:00Z');
    const groupId = '507f1f77bcf86cd799439101';
    const userId = '507f1f77bcf86cd799439102';
    const reqId = '507f1f77bcf86cd799439103';

    const groupDoc = {
      _id: groupId,
      status: 'FORMING',
      journeyId: null,
      expectedDeparture: new Date(now.getTime() - 65 * 60 * 1000),
      matchingWindowEndsAt: new Date(now.getTime() - 35 * 60 * 1000),
      lastActivityAt: new Date(now.getTime() - 65 * 60 * 1000),
      members: [{ userId, travelRequestId: reqId, status: 'ACTIVE' }],
      inactivityWarningSentAt: null,
      autoCancelAt: null,
      cleanupAt: null,
      save: async () => groupDoc,
    };

    const fakeIo = createFakeIo();
    emitter.setIO(fakeIo);

    const stubs = [
      mock.method(TravelRequest, 'updateMany', async () => ({ modifiedCount: 1 })),
      mock.method(ConnectionRequest, 'updateMany', async () => ({ modifiedCount: 0 })),
      mock.method(TravelGroup, 'find', async (query) => {
        if (query?.cleanupAt) return [];
        if (query?.status?.$in) return [groupDoc];
        return [];
      }),
      mock.method(TravelRequest, 'find', () => ({
        select: async () => [
          { _id: reqId, expectedDeparture: groupDoc.expectedDeparture },
        ],
      })),
      mock.method(Journey, 'find', async () => []),
      mock.method(mongoose, 'startSession', async () => ({
        withTransaction: async (fn) => fn(),
        endSession: async () => {},
      })),
      mock.method(TravelGroup, 'findById', () => ({
        session: async () => groupDoc,
      })),
      mock.method(Message, 'create', async (docs) => [{ _id: 'sys1', ...docs[0] }]),
    ];

    try {
      const stats = await lifecycleService.processLifecycleSweep(now);
      assert.equal(stats.expiredSoloGroups, 1);
      assert.equal(groupDoc.status, 'CANCELLED');
      assert.ok(groupDoc.cleanupAt instanceof Date);
      assert.equal(
        groupDoc.cleanupAt.getTime(),
        now.getTime() + lifecycleService.LIFECYCLE_CONFIG.cancelledGroupRetentionMs
      );
      assert.ok(
        fakeIo.emitted.some(
          (e) => e.event === 'notification:group_updated' && e.payload.reason === 'GROUP_EXPIRED'
        )
      );
    } finally {
      emitter.setIO(null);
      stubs.forEach((s) => s.mock.restore());
    }
  });

  it('ignores scheduled waiting time before future departure and skips GPS-off / SOS journeys', async () => {
    const now = new Date('2026-12-12T10:00:00Z');
    const groupFuture = {
      _id: '507f1f77bcf86cd799439104',
      status: 'READY',
      journeyId: null,
      expectedDeparture: new Date(now.getTime() + 3 * 60 * 60 * 1000),
      matchingWindowEndsAt: new Date(now.getTime() + 3 * 60 * 60 * 1000),
      lastActivityAt: new Date(now.getTime() - 2 * 60 * 60 * 1000),
      members: [
        { userId: 'u1', travelRequestId: 'r1', status: 'ACTIVE' },
        { userId: 'u2', travelRequestId: 'r2', status: 'ACTIVE' },
      ],
      inactivityWarningSentAt: null,
      autoCancelAt: null,
    };

    const gpsOffJourney = {
      _id: '507f1f77bcf86cd799439105',
      groupId: 'g-gps-off',
      status: 'IN_PROGRESS',
      sosTriggeredAt: null,
      startedAt: new Date(now.getTime() - 3 * 60 * 60 * 1000),
      memberLocations: [],
    };

    const stubs = [
      mock.method(TravelRequest, 'updateMany', async () => ({ modifiedCount: 0 })),
      mock.method(ConnectionRequest, 'updateMany', async () => ({ modifiedCount: 0 })),
      mock.method(TravelGroup, 'find', async (query) => {
        if (query?.cleanupAt) return [];
        if (query?.status?.$in) return [groupFuture];
        return [];
      }),
      mock.method(TravelRequest, 'find', () => ({
        select: async () => [
          { _id: 'r1', expectedDeparture: groupFuture.expectedDeparture },
          { _id: 'r2', expectedDeparture: groupFuture.expectedDeparture },
        ],
      })),
      mock.method(Journey, 'find', async (filter) => {
        // Ensures backend queries specifically with sosTriggeredAt: null
        assert.equal(filter.sosTriggeredAt, null);
        return [gpsOffJourney];
      }),
    ];

    try {
      const stats = await lifecycleService.processLifecycleSweep(now);
      assert.equal(stats.keepAliveWarningsSent, 0);
      assert.equal(stats.journeyStaleWarningsSent, 0);
      assert.equal(stats.journeysMarkedNeedsConfirmation, 0);
    } finally {
      stubs.forEach((s) => s.mock.restore());
    }
  });

  it('enforces Keep Alive (30m x max 2 extensions) by any active member', async () => {
    const groupId = '507f1f77bcf86cd799439106';
    const userB = '507f1f77bcf86cd799439107';

    const groupDoc = {
      _id: groupId,
      status: 'READY',
      keepAliveCount: 0,
      keepAliveUntil: null,
      inactivityWarningSentAt: new Date(),
      autoCancelAt: new Date(Date.now() + 5 * 60 * 1000),
      matchingWindowEndsAt: new Date(),
      members: [
        { userId: '507f1f77bcf86cd799439108', status: 'ACTIVE' },
        { userId: userB, status: 'ACTIVE' },
      ],
      isActiveMember(uid) {
        return this.members.some((m) => m.status === 'ACTIVE' && String(m.userId) === String(uid));
      },
      save: async () => groupDoc,
    };

    const fakeIo = createFakeIo();
    emitter.setIO(fakeIo);

    const stubs = [
      mock.method(mongoose, 'startSession', async () => ({
        withTransaction: async (fn) => fn(),
        endSession: async () => {},
      })),
      mock.method(TravelGroup, 'findById', () => ({
        session: async () => groupDoc,
      })),
      mock.method(User, 'findById', () => ({
        select: async () => ({ name: 'Rider B' }),
      })),
      mock.method(Message, 'create', async (docs) => [{ _id: 'sys2', ...docs[0] }]),
    ];

    try {
      await lifecycleService.confirmKeepAlive(userB, groupId);
      assert.equal(groupDoc.keepAliveCount, 1);
      assert.equal(groupDoc.inactivityWarningSentAt, null);
      assert.equal(groupDoc.autoCancelAt, null);
      assert.ok(groupDoc.keepAliveUntil instanceof Date);

      await lifecycleService.confirmKeepAlive(userB, groupId);
      assert.equal(groupDoc.keepAliveCount, 2);

      await assert.rejects(
        () => lifecycleService.confirmKeepAlive(userB, groupId),
        (err) => err.code === 'KEEP_ALIVE_LIMIT_REACHED'
      );
    } finally {
      emitter.setIO(null);
      stubs.forEach((s) => s.mock.restore());
    }
  });

  it('flags stationary GPS journey as NEEDS_CONFIRMATION (never auto-COMPLETED) and restores via confirmJourneyActive', async () => {
    const now = new Date('2026-12-12T12:00:00Z');
    const journeyId = '507f1f77bcf86cd799439109';
    const groupId = '507f1f77bcf86cd799439110';
    const userB = '507f1f77bcf86cd799439111';

    const warnedAt = new Date(now.getTime() - 12 * 60 * 1000);
    const journeyDoc = {
      _id: journeyId,
      groupId,
      status: 'IN_PROGRESS',
      sosTriggeredAt: null,
      startedAt: new Date(now.getTime() - 90 * 60 * 1000),
      lastMovementAt: new Date(now.getTime() - 80 * 60 * 1000),
      lastTripActivityAt: new Date(now.getTime() - 80 * 60 * 1000),
      staleWarningSentAt: warnedAt,
      staleConfirmDeadlineAt: new Date(now.getTime() - 2 * 60 * 1000),
      memberLocations: [{ userId: userB, coordinates: [83.4, 18.1] }],
      save: async () => journeyDoc,
    };

    const groupDoc = {
      _id: groupId,
      members: [{ userId: userB, status: 'ACTIVE' }],
      isActiveMember(uid) {
        return this.members.some((m) => m.status === 'ACTIVE' && String(m.userId) === String(uid));
      },
    };

    const fakeIo = createFakeIo();
    emitter.setIO(fakeIo);

    const stubs = [
      mock.method(TravelRequest, 'updateMany', async () => ({ modifiedCount: 0 })),
      mock.method(ConnectionRequest, 'updateMany', async () => ({ modifiedCount: 0 })),
      mock.method(TravelGroup, 'find', async () => []),
      mock.method(Journey, 'find', async () => [journeyDoc]),
      mock.method(Journey, 'findOneAndUpdate', async (_filter, update) => {
        Object.assign(journeyDoc, update.$set);
        return journeyDoc;
      }),
      mock.method(TravelGroup, 'findById', (id) => {
        assert.equal(String(id), groupId);
        return {
          select: async () => groupDoc,
          session: async () => groupDoc,
        };
      }),
      mock.method(Message, 'create', async (docs) => [{ _id: 'sys3', ...docs[0] }]),
      mock.method(mongoose, 'startSession', async () => ({
        withTransaction: async (fn) => fn(),
        endSession: async () => {},
      })),
      mock.method(Journey, 'findById', () => ({
        session: async () => journeyDoc,
      })),
      mock.method(User, 'findById', () => ({
        select: async () => ({ name: 'Rider B' }),
      })),
    ];

    try {
      const stats = await lifecycleService.processLifecycleSweep(now);
      assert.equal(stats.journeysMarkedNeedsConfirmation, 1);
      assert.equal(journeyDoc.status, 'NEEDS_CONFIRMATION');

      const res = await lifecycleService.confirmJourneyActive(userB, journeyId);
      assert.equal(res.journey.status, 'IN_PROGRESS');
      assert.equal(res.journey.staleWarningSentAt, null);
      assert.equal(res.journey.staleConfirmDeadlineAt, null);
    } finally {
      emitter.setIO(null);
      stubs.forEach((s) => s.mock.restore());
    }
  });

  it('purges CANCELLED groups without Journey past cleanupAt along with messages and connections', async () => {
    const now = new Date('2026-12-12T12:00:00Z');
    const purgeId = '507f1f77bcf86cd799439120';

    let capturedFindFilter = null;
    let deletedMsgFilter = null;
    let deletedConnFilter = null;
    let deletedGroupFilter = null;

    const stubs = [
      mock.method(TravelRequest, 'updateMany', async () => ({ modifiedCount: 0 })),
      mock.method(ConnectionRequest, 'updateMany', async () => ({ modifiedCount: 0 })),
      mock.method(Journey, 'find', async () => []),
      mock.method(TravelGroup, 'find', (query) => {
        if (query?.cleanupAt) {
          capturedFindFilter = query;
          return { select: async () => [{ _id: purgeId }] };
        }
        return [];
      }),
      mock.method(Message, 'deleteMany', async (filter) => {
        deletedMsgFilter = filter;
        return { deletedCount: 3 };
      }),
      mock.method(ConnectionRequest, 'deleteMany', async (filter) => {
        deletedConnFilter = filter;
        return { deletedCount: 1 };
      }),
      mock.method(TravelGroup, 'deleteMany', async (filter) => {
        deletedGroupFilter = filter;
        return { deletedCount: 1 };
      }),
    ];

    try {
      const stats = await lifecycleService.processLifecycleSweep(now);
      assert.equal(capturedFindFilter.status, 'CANCELLED');
      assert.equal(capturedFindFilter.journeyId, null);
      assert.equal(stats.purgedCancelledGroups, 1);
      assert.deepEqual(deletedMsgFilter, { groupId: { $in: [purgeId] } });
      assert.ok(Array.isArray(deletedConnFilter.$or));
      assert.equal(deletedGroupFilter.journeyId, null);
    } finally {
      stubs.forEach((s) => s.mock.restore());
    }
  });
});

