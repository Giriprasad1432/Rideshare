const mongoose = require('mongoose');
const Journey = require('../models/Journey');
const TravelGroup = require('../models/TravelGroup');
const TravelRequest = require('../models/TravelRequest');
const ConnectionRequest = require('../models/ConnectionRequest');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { runWithOptionalTransaction } = require('../utils/transaction');
const { isValidLngLat } = require('../models/schemas/locationSchema');
const { haversineDistanceMeters } = require('../utils/geo');
const { postSystemMessage } = require('./messageService');
const { LIFECYCLE_CONFIG } = require('./lifecycleService');
const {
  emitToGroup,
  emitToUser,
  leaveUserFromGroupRoom,
} = require('../socket/emitter');

async function getUserDisplayName(userId) {
  if (!userId) return null;
  const user = await User.findById(userId).select('name');
  return user?.name || null;
}

function ensureValidId(id, label) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, `Invalid ${label}`, 'INVALID_ID');
  }
}

async function createGroupFromRequest(userId, payload = {}) {
  return runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const {
      travelRequestId,
      maxMembers = 8,
      pickupRadiusMeters = 1000,
      destinationRadiusMeters = 2000,
      isPubliclyDiscoverable = true,
      willingToConnect = true,
      matchingWindowEndsAt,
    } = payload;

    let reqDoc;
    if (travelRequestId) {
      ensureValidId(travelRequestId, 'travelRequestId');
      reqDoc = await TravelRequest.findById(travelRequestId).session(session);
    } else {
      reqDoc = await TravelRequest.findOne({ createdBy: userId, status: 'SEARCHING' }).session(session);
    }

    if (!reqDoc || String(reqDoc.createdBy) !== String(userId)) {
      throw new AppError(404, 'Active SEARCHING travel request not found', 'REQUEST_NOT_FOUND');
    }

    const now = new Date();
    if (reqDoc.status !== 'SEARCHING' || reqDoc.expiresAt <= now) {
      throw new AppError(409, 'Only active SEARCHING requests can start a group', 'REQUEST_NOT_SEARCHING');
    }

    const existingGroup = await TravelGroup.findActiveGroupForUser(userId, session);
    if (existingGroup) {
      throw new AppError(409, 'You already belong to an active travel group', 'ACTIVE_GROUP_EXISTS');
    }

    if (reqDoc.passengerCount > maxMembers) {
      throw new AppError(400, 'maxMembers cannot be less than passengerCount', 'CAPACITY_EXCEEDED');
    }

    const cutoff = matchingWindowEndsAt ? new Date(matchingWindowEndsAt) : reqDoc.expiresAt;
    if (Number.isNaN(cutoff.getTime()) || cutoff <= now) {
      throw new AppError(400, 'matchingWindowEndsAt must be a future date', 'INVALID_DATE');
    }

    const [group] = await TravelGroup.create(
      [
        {
          createdBy: userId,
          members: [
            {
              userId,
              travelRequestId: reqDoc._id,
              passengerCount: reqDoc.passengerCount,
              joinedAt: now,
              status: 'ACTIVE',
            },
          ],
          pickupLocation: reqDoc.pickupLocation,
          destination: reqDoc.destination,
          pickupRadiusMeters,
          destinationRadiusMeters,
          expectedDeparture: reqDoc.expectedDeparture,
          maxMembers,
          status: 'FORMING',
          isPubliclyDiscoverable,
          willingToConnect,
          matchingWindowEndsAt: cutoff,
          lastActivityAt: now,
        },
      ],
      opts
    );

    reqDoc.status = 'MATCHED';
    reqDoc.groupId = group._id;
    await reqDoc.save(opts);

    await ConnectionRequest.updateMany(
      {
        status: 'PENDING',
        $or: [{ travelRequestId: reqDoc._id }, { targetRequestId: reqDoc._id }],
      },
      { $set: { status: 'CANCELLED' } },
      opts
    );

    await postSystemMessage(group._id, 'Travel group created.', session);

    return group;
  });
}

async function getMyActiveGroup(userId) {
  return TravelGroup.findOne({
    status: { $in: ['FORMING', 'READY', 'ACTIVE'] },
    members: { $elemMatch: { userId, status: 'ACTIVE' } },
  })
    .populate('members.userId', 'name userType affiliation profileImage')
    .populate('journeyId');
}

async function getGroupById(userId, groupId) {
  ensureValidId(groupId, 'groupId');
  const group = await TravelGroup.findById(groupId)
    .populate('members.userId', 'name userType affiliation profileImage')
    .populate('journeyId');

  if (!group) {
    throw new AppError(404, 'Travel group not found', 'GROUP_NOT_FOUND');
  }

  if (!group.isActiveMember(userId)) {
    throw new AppError(403, 'Only active group members can view full group details', 'FORBIDDEN');
  }

  return group;
}

async function leaveGroup(userId, groupId, { reopenRequest = false } = {}) {
  ensureValidId(groupId, 'groupId');

  const result = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const group = await TravelGroup.findById(groupId).session(session);
    if (!group) {
      throw new AppError(404, 'Travel group not found', 'GROUP_NOT_FOUND');
    }

    if (!group.isActiveMember(userId)) {
      throw new AppError(403, 'You are not an active member of this group', 'NOT_A_MEMBER');
    }

    if (['COMPLETED', 'CANCELLED'].includes(group.status)) {
      throw new AppError(409, `Group is already ${group.status.toLowerCase()}`, 'GROUP_CLOSED');
    }

    const wasActiveTrip = group.status === 'ACTIVE';

    let leftMember = null;
    for (const member of group.members) {
      if (member.status === 'ACTIVE' && String(member.userId) === String(userId)) {
        member.status = 'LEFT';
        member.lastKnownLocation = undefined;
        leftMember = member;
      }
    }

    const remainingActive = group.members.filter((m) => m.status === 'ACTIVE');
    let newOrganizerId = null;
    const now = new Date();

    if (remainingActive.length === 0) {
      group.status = wasActiveTrip ? 'COMPLETED' : 'CANCELLED';
      group.willingToConnect = false;
      group.inactivityWarningSentAt = null;
      group.autoCancelAt = null;
      if (!wasActiveTrip && !group.journeyId) {
        group.cleanupAt = new Date(now.getTime() + LIFECYCLE_CONFIG.cancelledGroupRetentionMs);
      }
    } else {
      if (String(group.createdBy) === String(userId)) {
        // Auto-transfer organizer role so the remaining group is never deadlocked
        group.createdBy = remainingActive[0].userId;
        newOrganizerId = String(remainingActive[0].userId);
      }
      if (!wasActiveTrip) {
        group.lastActivityAt = now;
        group.inactivityWarningSentAt = null;
        group.autoCancelAt = null;
      }
    }

    await group.save(opts);

    if (leftMember?.travelRequestId) {
      const reqDoc = await TravelRequest.findById(leftMember.travelRequestId).session(session);
      if (reqDoc && reqDoc.status === 'MATCHED') {
        const now = new Date();
        if (wasActiveTrip) {
          reqDoc.status = 'COMPLETED';
        } else if (reopenRequest && reqDoc.expiresAt > now) {
          reqDoc.status = 'SEARCHING';
          reqDoc.groupId = null;
        } else {
          reqDoc.status = 'CANCELLED';
        }
        await reqDoc.save(opts);
      }
    }

    let journeyDoc = null;
    let journeyAutoCompleted = false;

    if (wasActiveTrip) {
      const journey = await Journey.findOne({ groupId: group._id }).session(session);
      if (journey && ['IN_PROGRESS', 'NEEDS_CONFIRMATION'].includes(journey.status)) {
        journey.memberLocations = (journey.memberLocations || []).filter(
          (loc) => String(loc.userId) !== String(userId)
        );
        for (const link of journey.shareLinks || []) {
          if (!link.revokedAt && String(link.createdBy) === String(userId)) {
            link.revokedAt = now;
          } else if (
            remainingActive.length === 0 &&
            !link.revokedAt &&
            link.expiresAt > now
          ) {
            link.expiresAt = new Date(now.getTime() + 15 * 60 * 1000);
          }
        }

        if (remainingActive.length === 0) {
          journey.status = 'COMPLETED';
          journey.endedAt = now;
          journey.memberLocations = [];
          journeyAutoCompleted = true;
        }

        await journey.save(opts);
        journeyDoc = journey;
      }
    }

    if (['CANCELLED', 'COMPLETED'].includes(group.status)) {
      await ConnectionRequest.updateMany(
        {
          status: 'PENDING',
          $or: [{ travelGroupId: group._id }, { sourceGroupId: group._id }],
        },
        { $set: { status: 'CANCELLED' } },
        opts
      );
    }

    const actorName = await getUserDisplayName(userId);
    let leaveText = `${actorName || 'A member'} left the group.`;
    if (wasActiveTrip) {
      leaveText = journeyAutoCompleted
        ? `${actorName || 'A rider'} dropped off. All riders have left, so the journey is complete.`
        : `${actorName || 'A rider'} dropped off and left the active trip.`;
    }
    const systemMessage = await postSystemMessage(group._id, leaveText, session);

    const remainingUserIds = remainingActive.map((m) => String(m.userId));
    return {
      group,
      systemMessage,
      actorName,
      remainingUserIds,
      wasActiveTrip,
      newOrganizerId,
      journeyDoc,
      journeyAutoCompleted,
    };
  });

  leaveUserFromGroupRoom(userId, groupId);

  if (result.wasActiveTrip && result.journeyDoc) {
    emitToGroup(groupId, 'journey:location_updated', {
      groupId: String(groupId),
      journeyId: String(result.journeyDoc._id),
      userId: String(userId),
      sharing: false,
      updatedAt: new Date().toISOString(),
    });
    if (result.journeyAutoCompleted) {
      emitToGroup(groupId, 'journey:completed', {
        journey: result.journeyDoc,
        groupId: String(groupId),
      });
    }
  }

  const payload = {
    groupId: String(groupId),
    reason: 'MEMBER_LEFT',
    status: result.group.status,
    actorId: String(userId),
    actorName: result.actorName,
    wasActiveTrip: result.wasActiveTrip,
    ...(result.newOrganizerId ? { newOrganizerId: result.newOrganizerId } : {}),
  };

  emitToGroup(groupId, 'chat:message', result.systemMessage);
  emitToGroup(groupId, 'notification:group_updated', payload);
  for (const memberId of result.remainingUserIds) {
    emitToUser(memberId, 'notification:group_updated', payload);
  }

  return { group: result.group };
}

async function closeGroupMatching(userId, groupId) {
  ensureValidId(groupId, 'groupId');

  const result = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const group = await TravelGroup.findById(groupId).session(session);
    if (!group) {
      throw new AppError(404, 'Travel group not found', 'GROUP_NOT_FOUND');
    }

    if (!group.isActiveMember(userId) || String(group.createdBy) !== String(userId)) {
      throw new AppError(403, 'Only the group organizer can close matching', 'FORBIDDEN');
    }

    if (group.status !== 'FORMING') {
      throw new AppError(409, 'Only FORMING groups can close matching', 'INVALID_GROUP_STATE');
    }

    const now = new Date();
    group.status = 'READY';
    group.willingToConnect = false;
    group.lastActivityAt = now;
    group.inactivityWarningSentAt = null;
    group.autoCancelAt = null;
    await group.save(opts);

    await ConnectionRequest.updateMany(
      {
        status: 'PENDING',
        $or: [{ travelGroupId: group._id }, { sourceGroupId: group._id }],
      },
      { $set: { status: 'CANCELLED' } },
      opts
    );

    const systemMessage = await postSystemMessage(
      group._id,
      'Group formation closed. Ready for journey.',
      session
    );

    return { group, systemMessage };
  });

  const actorName = await getUserDisplayName(userId);
  emitToGroup(groupId, 'chat:message', result.systemMessage);
  emitToGroup(groupId, 'notification:group_updated', {
    groupId: String(groupId),
    reason: 'MATCHING_CLOSED',
    status: result.group.status,
    actorId: String(userId),
    actorName,
  });

  return result.group;
}

async function reopenGroupMatching(userId, groupId) {
  ensureValidId(groupId, 'groupId');

  const result = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const group = await TravelGroup.findById(groupId).session(session);
    if (!group) {
      throw new AppError(404, 'Travel group not found', 'GROUP_NOT_FOUND');
    }

    if (!group.isActiveMember(userId) || String(group.createdBy) !== String(userId)) {
      throw new AppError(403, 'Only the group organizer can reopen matching', 'FORBIDDEN');
    }

    if (group.status !== 'READY') {
      throw new AppError(409, 'Only READY groups can reopen matching', 'INVALID_GROUP_STATE');
    }

    const now = new Date();
    if (group.matchingWindowEndsAt <= now) {
      throw new AppError(
        409,
        'Matching window has already expired for this trip',
        'MATCHING_WINDOW_EXPIRED'
      );
    }

    group.status = 'FORMING';
    group.willingToConnect = true;
    group.lastActivityAt = now;
    group.inactivityWarningSentAt = null;
    group.autoCancelAt = null;
    await group.save(opts);

    const systemMessage = await postSystemMessage(
      group._id,
      'Matching reopened. Group is open for connections again.',
      session
    );

    return { group, systemMessage };
  });

  const actorName = await getUserDisplayName(userId);
  emitToGroup(groupId, 'chat:message', result.systemMessage);
  emitToGroup(groupId, 'notification:group_updated', {
    groupId: String(groupId),
    reason: 'MATCHING_REOPENED',
    status: result.group.status,
    actorId: String(userId),
    actorName,
  });

  return result.group;
}

async function splitGroup(userId, groupId, { memberUserIds } = {}) {
  ensureValidId(groupId, 'groupId');

  if (!Array.isArray(memberUserIds) || memberUserIds.length === 0) {
    throw new AppError(400, 'memberUserIds must be a non-empty array', 'INVALID_SPLIT_MEMBERS');
  }

  const targetIds = new Set(memberUserIds.map(String));

  const result = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const group = await TravelGroup.findById(groupId).session(session);
    if (!group) {
      throw new AppError(404, 'Travel group not found', 'GROUP_NOT_FOUND');
    }

    if (!group.isActiveMember(userId)) {
      throw new AppError(403, 'Only active group members can split the group', 'FORBIDDEN');
    }

    if (!['FORMING', 'READY'].includes(group.status)) {
      throw new AppError(409, 'Cannot split a group after journey has started or ended', 'INVALID_GROUP_STATE');
    }

    const activeMembers = group.members.filter((m) => m.status === 'ACTIVE');
    const movingMembers = activeMembers.filter((m) => targetIds.has(String(m.userId)));
    const stayingMembers = activeMembers.filter((m) => !targetIds.has(String(m.userId)));

    if (movingMembers.length === 0 || stayingMembers.length === 0) {
      throw new AppError(
        400,
        'Split must leave at least 1 active member in both groups',
        'INVALID_SPLIT_PARTITION'
      );
    }

    const now = new Date();
    for (const member of group.members) {
      if (member.status === 'ACTIVE' && targetIds.has(String(member.userId))) {
        member.status = 'LEFT';
      }
    }

    const [splitGroupDoc] = await TravelGroup.create(
      [
        {
          createdBy: movingMembers[0].userId,
          members: movingMembers.map((m) => ({
            userId: m.userId,
            travelRequestId: m.travelRequestId,
            passengerCount: m.passengerCount,
            joinedAt: now,
            status: 'ACTIVE',
          })),
          pickupLocation: group.pickupLocation,
          destination: group.destination,
          pickupRadiusMeters: group.pickupRadiusMeters,
          destinationRadiusMeters: group.destinationRadiusMeters,
          expectedDeparture: group.expectedDeparture,
          maxMembers: group.maxMembers,
          status: group.status === 'READY' ? 'READY' : 'FORMING',
          isPubliclyDiscoverable: group.isPubliclyDiscoverable,
          willingToConnect: group.status === 'FORMING',
          matchingWindowEndsAt: group.matchingWindowEndsAt,
          lastActivityAt: new Date(),
        },
      ],
      opts
    );

    group.lastActivityAt = new Date();
    group.inactivityWarningSentAt = null;
    group.autoCancelAt = null;

    const movedRequestIds = movingMembers.map((m) => m.travelRequestId);
    await Promise.all([
      group.save(opts),
      TravelRequest.updateMany(
        { _id: { $in: movedRequestIds }, status: 'MATCHED' },
        { $set: { groupId: splitGroupDoc._id } },
        opts
      ),
      ConnectionRequest.updateMany(
        {
          connectionType: 'GROUP_TO_GROUP',
          status: 'PENDING',
          $or: [{ sourceGroupId: group._id }, { travelGroupId: group._id }],
        },
        { $set: { status: 'CANCELLED' } },
        opts
      ),
    ]);

    const [origMsg, splitMsg] = await Promise.all([
      postSystemMessage(
        group._id,
        `Group split: ${movingMembers.length} member(s) moved to a new group.`,
        session
      ),
      postSystemMessage(
        splitGroupDoc._id,
        `New group created from split with ${movingMembers.length} member(s).`,
        session
      ),
    ]);

    const movedUserIds = movingMembers.map((m) => String(m.userId));
    return { originalGroup: group, newGroup: splitGroupDoc, origMsg, splitMsg, movedUserIds };
  });

  for (const movedId of result.movedUserIds) {
    leaveUserFromGroupRoom(movedId, groupId);
  }

  emitToGroup(groupId, 'chat:message', result.origMsg);
  emitToGroup(groupId, 'notification:group_updated', {
    groupId: String(groupId),
    reason: 'GROUP_SPLIT',
    newGroupId: String(result.newGroup._id),
  });

  return { originalGroup: result.originalGroup, newGroup: result.newGroup };
}

async function checkInAtPickup(userId, groupId, { coordinates } = {}) {
  ensureValidId(groupId, 'groupId');

  if (!isValidLngLat(coordinates)) {
    throw new AppError(
      400,
      'Valid [longitude, latitude] coordinates are required to check in',
      'INVALID_COORDINATES'
    );
  }

  const group = await TravelGroup.findById(groupId);
  if (!group) {
    throw new AppError(404, 'Travel group not found', 'GROUP_NOT_FOUND');
  }

  if (!group.isActiveMember(userId)) {
    throw new AppError(403, 'Only active group members can check in', 'FORBIDDEN');
  }

  if (!['FORMING', 'READY'].includes(group.status)) {
    throw new AppError(409, 'Pickup check-in is only available before journey starts', 'INVALID_GROUP_STATE');
  }

  const now = new Date();
  const cleanCoords = [coordinates[0], coordinates[1]];
  for (const member of group.members) {
    if (member.status === 'ACTIVE' && String(member.userId) === String(userId)) {
      member.lastKnownLocation = {
        coordinates: cleanCoords,
        updatedAt: now,
      };
    }
  }
  group.lastActivityAt = now;
  group.inactivityWarningSentAt = null;
  group.autoCancelAt = null;
  await group.save();

  const allowedRadiusMeters = group.pickupRadiusMeters || 1000;
  const distanceMeters = Math.round(
    haversineDistanceMeters(cleanCoords, group.pickupLocation.coordinates.coordinates)
  );
  const withinGeofence = distanceMeters <= allowedRadiusMeters;

  const actorName = await getUserDisplayName(userId);
  emitToGroup(groupId, 'notification:group_updated', {
    groupId: String(groupId),
    reason: 'PICKUP_CHECKIN',
    actorId: String(userId),
    actorName,
    distanceMeters,
    withinGeofence,
  });

  return { group, distanceMeters, allowedRadiusMeters, withinGeofence };
}

module.exports = {
  createGroupFromRequest,
  getMyActiveGroup,
  getGroupById,
  leaveGroup,
  closeGroupMatching,
  reopenGroupMatching,
  splitGroup,
  checkInAtPickup,
};
