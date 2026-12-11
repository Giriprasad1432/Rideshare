const { describe, it, mock } = require('node:test');
const assert = require('node:assert/strict');

const mongoose = require('mongoose');
const TravelGroup = require('../models/TravelGroup');
const TravelRequest = require('../models/TravelRequest');
const ConnectionRequest = require('../models/ConnectionRequest');
const Journey = require('../models/Journey');
const User = require('../models/User');
const Message = require('../models/Message');
const emitter = require('../socket/emitter');
const groupService = require('../services/groupService');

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

describe('groupService.leaveGroup during ACTIVE journey', () => {
  it('transfers organizer, completes leaving travel request, clears location/link, and keeps trip ACTIVE when riders remain', async () => {
    const groupId = '507f1f77bcf86cd799439020';
    const userA = '507f1f77bcf86cd799439011';
    const userB = '507f1f77bcf86cd799439012';
    const reqAId = '507f1f77bcf86cd799439031';
    const journeyId = '507f1f77bcf86cd799439041';

    const futureExpiry = new Date(Date.now() + 6 * 60 * 60 * 1000);

    const groupDoc = {
      _id: groupId,
      status: 'ACTIVE',
      createdBy: userA,
      willingToConnect: false,
      members: [
        { userId: userA, travelRequestId: reqAId, status: 'ACTIVE', lastKnownLocation: { coordinates: [83.4, 18.1] } },
        { userId: userB, travelRequestId: '507f1f77bcf86cd799439032', status: 'ACTIVE' },
      ],
      isActiveMember(uid) {
        return this.members.some((m) => m.status === 'ACTIVE' && String(m.userId) === String(uid));
      },
      save: async () => groupDoc,
    };

    const reqDoc = {
      _id: reqAId,
      status: 'MATCHED',
      expiresAt: futureExpiry,
      save: async () => reqDoc,
    };

    const journeyDoc = {
      _id: journeyId,
      groupId,
      status: 'IN_PROGRESS',
      endedAt: null,
      memberLocations: [
        { userId: userA, coordinates: [83.4, 18.1] },
        { userId: userB, coordinates: [83.41, 18.11] },
      ],
      shareLinks: [
        { token: 'tokA', createdBy: userA, revokedAt: null, expiresAt: futureExpiry },
        { token: 'tokB', createdBy: userB, revokedAt: null, expiresAt: futureExpiry },
      ],
      save: async () => journeyDoc,
    };

    const fakeIo = createFakeIo();
    emitter.setIO(fakeIo);

    const sessionStub = mock.method(mongoose, 'startSession', async () => ({
      withTransaction: async (fn) => fn(),
      endSession: async () => {},
    }));
    const groupFindStub = mock.method(TravelGroup, 'findById', () => ({
      session: async () => groupDoc,
    }));
    const reqFindStub = mock.method(TravelRequest, 'findById', () => ({
      session: async () => reqDoc,
    }));
    const journeyFindStub = mock.method(Journey, 'findOne', () => ({
      session: async () => journeyDoc,
    }));
    const userFindStub = mock.method(User, 'findById', () => ({
      select: async () => ({ name: 'Rider A' }),
    }));
    const msgCreateStub = mock.method(Message, 'create', async (docs) => [
      { _id: 'msg1', ...docs[0] },
    ]);

    try {
      const res = await groupService.leaveGroup(userA, groupId, { reopenRequest: true });

      assert.equal(res.group.status, 'ACTIVE');
      assert.equal(String(res.group.createdBy), userB);
      assert.equal(res.group.members[0].status, 'LEFT');
      assert.equal(res.group.members[0].lastKnownLocation, undefined);
      assert.equal(reqDoc.status, 'COMPLETED');

      assert.equal(journeyDoc.status, 'IN_PROGRESS');
      assert.equal(journeyDoc.memberLocations.length, 1);
      assert.equal(String(journeyDoc.memberLocations[0].userId), userB);
      assert.ok(journeyDoc.shareLinks[0].revokedAt instanceof Date);
      assert.equal(journeyDoc.shareLinks[1].revokedAt, null);

      assert.deepEqual(fakeIo.leftRooms, [
        { fromRoom: `user:${userA}`, leftRoom: `group:${groupId}` },
      ]);

      const locStopped = fakeIo.emitted.find((e) => e.event === 'journey:location_updated');
      assert.ok(locStopped);
      assert.equal(locStopped.payload.sharing, false);
      assert.equal(locStopped.payload.userId, userA);

      const groupNotice = fakeIo.emitted.find(
        (e) => e.event === 'notification:group_updated' && e.room === `user:${userB}`
      );
      assert.ok(groupNotice);
      assert.equal(groupNotice.payload.wasActiveTrip, true);
      assert.equal(groupNotice.payload.newOrganizerId, userB);
    } finally {
      emitter.setIO(null);
      sessionStub.mock.restore();
      groupFindStub.mock.restore();
      reqFindStub.mock.restore();
      journeyFindStub.mock.restore();
      userFindStub.mock.restore();
      msgCreateStub.mock.restore();
    }
  });

  it('auto-completes both TravelGroup and Journey when the last active rider drops off', async () => {
    const groupId = '507f1f77bcf86cd799439021';
    const userA = '507f1f77bcf86cd799439011';
    const userB = '507f1f77bcf86cd799439012';
    const reqAId = '507f1f77bcf86cd799439031';
    const journeyId = '507f1f77bcf86cd799439042';

    const futureExpiry = new Date(Date.now() + 6 * 60 * 60 * 1000);

    const groupDoc = {
      _id: groupId,
      status: 'ACTIVE',
      createdBy: userA,
      willingToConnect: true,
      members: [{ userId: userA, travelRequestId: reqAId, status: 'ACTIVE' }],
      isActiveMember(uid) {
        return this.members.some((m) => m.status === 'ACTIVE' && String(m.userId) === String(uid));
      },
      save: async () => groupDoc,
    };

    const reqDoc = {
      _id: reqAId,
      status: 'MATCHED',
      expiresAt: futureExpiry,
      save: async () => reqDoc,
    };

    const journeyDoc = {
      _id: journeyId,
      groupId,
      status: 'IN_PROGRESS',
      endedAt: null,
      memberLocations: [{ userId: userA, coordinates: [83.4, 18.1] }],
      shareLinks: [
        { token: 'tokA', createdBy: userA, revokedAt: null, expiresAt: futureExpiry },
        { token: 'tokB', createdBy: userB, revokedAt: null, expiresAt: futureExpiry },
      ],
      save: async () => journeyDoc,
    };

    const fakeIo = createFakeIo();
    emitter.setIO(fakeIo);

    const sessionStub = mock.method(mongoose, 'startSession', async () => ({
      withTransaction: async (fn) => fn(),
      endSession: async () => {},
    }));
    const groupFindStub = mock.method(TravelGroup, 'findById', () => ({
      session: async () => groupDoc,
    }));
    const reqFindStub = mock.method(TravelRequest, 'findById', () => ({
      session: async () => reqDoc,
    }));
    const journeyFindStub = mock.method(Journey, 'findOne', () => ({
      session: async () => journeyDoc,
    }));
    const connUpdateStub = mock.method(ConnectionRequest, 'updateMany', async () => ({ modifiedCount: 0 }));
    const userFindStub = mock.method(User, 'findById', () => ({
      select: async () => ({ name: 'Rider A' }),
    }));
    const msgCreateStub = mock.method(Message, 'create', async (docs) => [
      { _id: 'msg2', ...docs[0] },
    ]);

    try {
      const res = await groupService.leaveGroup(userA, groupId);

      assert.equal(res.group.status, 'COMPLETED');
      assert.equal(res.group.willingToConnect, false);
      assert.equal(reqDoc.status, 'COMPLETED');

      assert.equal(journeyDoc.status, 'COMPLETED');
      assert.ok(journeyDoc.endedAt instanceof Date);
      assert.equal(journeyDoc.memberLocations.length, 0);
      assert.ok(journeyDoc.shareLinks[0].revokedAt instanceof Date);
      assert.ok(journeyDoc.shareLinks[1].expiresAt <= new Date(Date.now() + 16 * 60 * 1000));
      assert.equal(connUpdateStub.mock.callCount(), 1);

      const completedEvt = fakeIo.emitted.find((e) => e.event === 'journey:completed');
      assert.ok(completedEvt);
      assert.equal(completedEvt.payload.groupId, groupId);
    } finally {
      emitter.setIO(null);
      sessionStub.mock.restore();
      groupFindStub.mock.restore();
      reqFindStub.mock.restore();
      journeyFindStub.mock.restore();
      connUpdateStub.mock.restore();
      userFindStub.mock.restore();
      msgCreateStub.mock.restore();
    }
  });
});

