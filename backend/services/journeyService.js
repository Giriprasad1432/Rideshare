const mongoose = require('mongoose');
const Journey = require('../models/Journey');
const TravelGroup = require('../models/TravelGroup');
const TravelRequest = require('../models/TravelRequest');
const ConnectionRequest = require('../models/ConnectionRequest');
const { isValidLngLat } = require('../models/schemas/locationSchema');
const AppError = require('../utils/AppError');
const { haversineDistanceMeters } = require('../utils/geo');
const { runWithOptionalTransaction } = require('../utils/transaction');
const { postSystemMessage } = require('./messageService');
const { emitToGroup } = require('../socket/emitter');

function ensureValidId(id, label) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, `Invalid ${label}`, 'INVALID_ID');
  }
}

async function startJourney(userId, payload = {}) {
  const { groupId, startMethod = 'GPS', coordinates, pickupConfirmed } = payload;
  ensureValidId(groupId, 'groupId');

  if (!['GPS', 'MANUAL'].includes(startMethod)) {
    throw new AppError(400, 'startMethod must be GPS or MANUAL', 'INVALID_START_METHOD');
  }

  const result = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const group = await TravelGroup.findById(groupId).session(session);
    if (!group) {
      throw new AppError(404, 'Travel group not found', 'GROUP_NOT_FOUND');
    }

    if (!group.isActiveMember(userId)) {
      throw new AppError(403, 'Only active group members can start the journey', 'FORBIDDEN');
    }

    if (!['FORMING', 'READY'].includes(group.status)) {
      throw new AppError(
        409,
        `Cannot start journey when group status is ${group.status}`,
        'INVALID_GROUP_STATE'
      );
    }

    const existingActive = await Journey.findOne({
      groupId: group._id,
      status: { $in: ['NOT_STARTED', 'IN_PROGRESS'] },
    }).session(session);

    if (existingActive) {
      throw new AppError(409, 'An active journey already exists for this group', 'JOURNEY_EXISTS');
    }

    let initialCoordinates;
    if (startMethod === 'GPS') {
      if (!isValidLngLat(coordinates)) {
        throw new AppError(
          400,
          'Valid GPS [longitude, latitude] coordinates are required when startMethod is GPS',
          'INVALID_COORDINATES'
        );
      }

      const allowedRadiusMeters = group.pickupRadiusMeters || 1000;
      const distanceMeters = Math.round(
        haversineDistanceMeters(coordinates, group.pickupLocation.coordinates.coordinates)
      );

      if (distanceMeters > allowedRadiusMeters) {
        throw new AppError(
          400,
          `You are ${distanceMeters}m away from the pickup area (limit ${allowedRadiusMeters}m). Move closer or use MANUAL pickup confirmation.`,
          'OUTSIDE_PICKUP_GEOFENCE',
          { distanceMeters, allowedRadiusMeters }
        );
      }

      initialCoordinates = [coordinates[0], coordinates[1]];
    } else {
      if (pickupConfirmed !== true) {
        throw new AppError(
          400,
          'pickupConfirmed must be true when using MANUAL startMethod',
          'PICKUP_CONFIRMATION_REQUIRED'
        );
      }
      initialCoordinates = isValidLngLat(coordinates)
        ? [coordinates[0], coordinates[1]]
        : [...group.pickupLocation.coordinates.coordinates];
    }

    const now = new Date();
    const [journey] = await Journey.create(
      [
        {
          groupId: group._id,
          startedBy: userId,
          startMethod,
          status: 'IN_PROGRESS',
          startedAt: now,
          endedAt: null,
          memberLocations: [
            {
              userId,
              coordinates: initialCoordinates,
              updatedAt: now,
              pickupConfirmed: true,
            },
          ],
        },
      ],
      opts
    );

    group.status = 'ACTIVE';
    group.willingToConnect = false;
    group.journeyId = journey._id;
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
      `Journey started (${startMethod}).`,
      session
    );

    return { journey, group, systemMessage };
  });

  emitToGroup(groupId, 'chat:message', result.systemMessage);
  emitToGroup(groupId, 'journey:started', {
    journey: result.journey,
    groupId: String(groupId),
  });
  emitToGroup(groupId, 'notification:group_updated', {
    groupId: String(groupId),
    reason: 'JOURNEY_STARTED',
    status: result.group.status,
  });

  return result.journey;
}

async function updateMemberLocation(userId, journeyId, payload = {}) {
  ensureValidId(journeyId, 'journeyId');
  const { coordinates, pickupConfirmed } = payload;

  if (!isValidLngLat(coordinates)) {
    throw new AppError(
      400,
      'coordinates must be a valid [longitude, latitude] pair',
      'INVALID_COORDINATES'
    );
  }

  const journey = await Journey.findById(journeyId);
  if (!journey) {
    throw new AppError(404, 'Journey not found', 'JOURNEY_NOT_FOUND');
  }

  if (journey.status !== 'IN_PROGRESS') {
    throw new AppError(409, 'Location updates are only allowed while journey is IN_PROGRESS', 'JOURNEY_NOT_IN_PROGRESS');
  }

  const group = await TravelGroup.findById(journey.groupId).select('members');
  if (!group || !group.isActiveMember(userId)) {
    throw new AppError(403, 'Only active group members can share journey location', 'FORBIDDEN');
  }

  const now = new Date();
  const cleanCoords = [coordinates[0], coordinates[1]];
  const setFields = {
    'memberLocations.$.coordinates': cleanCoords,
    'memberLocations.$.updatedAt': now,
  };
  if (pickupConfirmed !== undefined) {
    setFields['memberLocations.$.pickupConfirmed'] = Boolean(pickupConfirmed);
  }

  let updated = await Journey.findOneAndUpdate(
    {
      _id: journey._id,
      status: 'IN_PROGRESS',
      'memberLocations.userId': userId,
    },
    { $set: setFields },
    { new: true }
  );

  if (!updated) {
    updated = await Journey.findOneAndUpdate(
      {
        _id: journey._id,
        status: 'IN_PROGRESS',
        'memberLocations.userId': { $ne: userId },
      },
      {
        $push: {
          memberLocations: {
            userId,
            coordinates: cleanCoords,
            updatedAt: now,
            pickupConfirmed: Boolean(pickupConfirmed),
          },
        },
      },
      { new: true }
    );
  }

  if (!updated) {
    throw new AppError(409, 'Journey is no longer in progress', 'JOURNEY_NOT_IN_PROGRESS');
  }

  const locationEvent = {
    journeyId: String(updated._id),
    groupId: String(updated.groupId),
    userId: String(userId),
    coordinates: cleanCoords,
    updatedAt: now,
    ...(pickupConfirmed !== undefined ? { pickupConfirmed: Boolean(pickupConfirmed) } : {}),
  };

  emitToGroup(updated.groupId, 'journey:location_updated', locationEvent);

  return { journey: updated, locationUpdate: locationEvent };
}

async function getJourneyById(userId, journeyId) {
  ensureValidId(journeyId, 'journeyId');

  const journey = await Journey.findById(journeyId)
    .populate('startedBy', 'name userType affiliation profileImage')
    .populate('memberLocations.userId', 'name userType affiliation profileImage');

  if (!journey) {
    throw new AppError(404, 'Journey not found', 'JOURNEY_NOT_FOUND');
  }

  const group = await TravelGroup.findById(journey.groupId).select('members');
  const isMember = group && group.members.some((m) => String(m.userId) === String(userId));
  if (!isMember) {
    throw new AppError(403, 'Only group members can view this journey', 'FORBIDDEN');
  }

  return journey;
}

async function getJourneyByGroup(userId, groupId) {
  ensureValidId(groupId, 'groupId');

  const group = await TravelGroup.findById(groupId).select('members journeyId');
  if (!group) {
    throw new AppError(404, 'Travel group not found', 'GROUP_NOT_FOUND');
  }

  const isMember = group.members.some((m) => String(m.userId) === String(userId));
  if (!isMember) {
    throw new AppError(403, 'Only group members can view this group journey', 'FORBIDDEN');
  }

  if (!group.journeyId) {
    return null;
  }

  return Journey.findById(group.journeyId)
    .populate('startedBy', 'name userType affiliation profileImage')
    .populate('memberLocations.userId', 'name userType affiliation profileImage');
}

async function finishJourney(userId, journeyId, targetStatus) {
  ensureValidId(journeyId, 'journeyId');

  const result = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const journey = await Journey.findById(journeyId).session(session);
    if (!journey) {
      throw new AppError(404, 'Journey not found', 'JOURNEY_NOT_FOUND');
    }

    const group = await TravelGroup.findById(journey.groupId).session(session);
    if (!group || !group.isActiveMember(userId)) {
      throw new AppError(403, 'Only active group members can update journey status', 'FORBIDDEN');
    }

    if (targetStatus === 'COMPLETED' && journey.status !== 'IN_PROGRESS') {
      throw new AppError(409, 'Only an IN_PROGRESS journey can be completed', 'INVALID_JOURNEY_STATE');
    }

    if (
      targetStatus === 'CANCELLED' &&
      !['NOT_STARTED', 'IN_PROGRESS'].includes(journey.status)
    ) {
      throw new AppError(409, 'Journey is already closed', 'INVALID_JOURNEY_STATE');
    }

    const now = new Date();
    journey.status = targetStatus;
    journey.endedAt = now;
    await journey.save(opts);

    group.status = targetStatus;
    group.willingToConnect = false;
    await group.save(opts);

    const activeRequestIds = group.members
      .filter((m) => m.status === 'ACTIVE')
      .map((m) => m.travelRequestId);
    if (activeRequestIds.length > 0) {
      await TravelRequest.updateMany(
        { _id: { $in: activeRequestIds }, status: 'MATCHED' },
        { $set: { status: targetStatus } },
        opts
      );
    }

    const text = targetStatus === 'COMPLETED' ? 'Journey completed.' : 'Journey cancelled.';
    const systemMessage = await postSystemMessage(group._id, text, session);

    return { journey, group, systemMessage };
  });

  const groupId = String(result.group._id);
  const eventName = targetStatus === 'COMPLETED' ? 'journey:completed' : 'journey:cancelled';

  emitToGroup(groupId, 'chat:message', result.systemMessage);
  emitToGroup(groupId, eventName, { journey: result.journey, groupId });
  emitToGroup(groupId, 'notification:group_updated', {
    groupId,
    reason: targetStatus === 'COMPLETED' ? 'JOURNEY_COMPLETED' : 'JOURNEY_CANCELLED',
    status: result.group.status,
  });

  return { journey: result.journey, group: result.group };
}

async function completeJourney(userId, journeyId) {
  return finishJourney(userId, journeyId, 'COMPLETED');
}

async function cancelJourney(userId, journeyId) {
  return finishJourney(userId, journeyId, 'CANCELLED');
}

module.exports = {
  startJourney,
  updateMemberLocation,
  getJourneyById,
  getJourneyByGroup,
  completeJourney,
  cancelJourney,
};
