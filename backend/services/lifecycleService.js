const mongoose = require('mongoose');
const TravelGroup = require('../models/TravelGroup');
const TravelRequest = require('../models/TravelRequest');
const ConnectionRequest = require('../models/ConnectionRequest');
const Journey = require('../models/Journey');
const Message = require('../models/Message');
const User = require('../models/User');
const AppError = require('../utils/AppError');
const { runWithOptionalTransaction } = require('../utils/transaction');
const {
  emitToGroup,
  emitToUser,
  leaveUserFromGroupRoom,
} = require('../socket/emitter');

const LIFECYCLE_CONFIG = Object.freeze({
  soloGraceAfterWindowMs: Number(process.env.GROUP_SOLO_GRACE_MS) || 30 * 60 * 1000,
  inactivityTimeoutMs: Number(process.env.GROUP_INACTIVITY_TIMEOUT_MS) || 60 * 60 * 1000,
  confirmationWarningMs: Number(process.env.LIFECYCLE_WARNING_MS) || 10 * 60 * 1000,
  keepAliveExtensionMs: Number(process.env.KEEP_ALIVE_EXTENSION_MS) || 30 * 60 * 1000,
  maxKeepAliveExtensions: Number(process.env.MAX_KEEP_ALIVE_EXTENSIONS) || 2,
  cancelledGroupRetentionMs:
    Number(process.env.CANCELLED_GROUP_RETENTION_MS) || 60 * 60 * 1000,
  stationaryTimeoutMs: Number(process.env.JOURNEY_STATIONARY_TIMEOUT_MS) || 60 * 60 * 1000,
  stationaryDistanceMeters: Number(process.env.JOURNEY_STATIONARY_METERS) || 100,
});

function ensureValidId(id, label) {
  if (!mongoose.isValidObjectId(id)) {
    throw new AppError(400, `Invalid ${label}`, 'INVALID_ID');
  }
}

async function createSystemMessage(groupId, text, session = null) {
  const [message] = await Message.create(
    [
      {
        groupId,
        senderId: null,
        text,
        messageType: 'SYSTEM',
      },
    ],
    session ? { session } : {}
  );
  return message;
}

/**
 * Computes the average expectedDeparture timestamp (ms) across active members'
 * linked TravelRequests, falling back to the group's anchor expectedDeparture.
 */
function computeGroupAverageDepartureMs(group, requestDepartureMap = new Map()) {
  const activeMembers = (group.members || []).filter((m) => m.status === 'ACTIVE');
  const times = [];

  for (const member of activeMembers) {
    const reqTime = requestDepartureMap.get(String(member.travelRequestId));
    if (Number.isFinite(reqTime)) {
      times.push(reqTime);
    }
  }

  if (times.length > 0) {
    const sum = times.reduce((acc, ts) => acc + ts, 0);
    return Math.round(sum / times.length);
  }

  const fallback = group.expectedDeparture ? new Date(group.expectedDeparture).getTime() : NaN;
  return Number.isFinite(fallback) ? fallback : Date.now();
}

/**
 * Marks meaningful group activity and clears any pending inactivity warning.
 */
async function touchGroupActivity(groupId, now = new Date(), session = null) {
  if (!groupId || !mongoose.isValidObjectId(groupId)) return;
  const opts = session ? { session } : {};
  await TravelGroup.updateOne(
    { _id: groupId, status: { $in: ['FORMING', 'READY'] } },
    {
      $set: {
        lastActivityAt: now,
        inactivityWarningSentAt: null,
        autoCancelAt: null,
      },
    },
    opts
  );
}

/**
 * Marks trip activity during an active journey and clears any pending stationary warning.
 */
async function touchJourneyActivity(groupId, now = new Date()) {
  if (!groupId || !mongoose.isValidObjectId(groupId)) return;
  await Journey.updateOne(
    { groupId, status: 'IN_PROGRESS', sosTriggeredAt: null },
    {
      $set: {
        lastTripActivityAt: now,
        staleWarningSentAt: null,
        staleConfirmDeadlineAt: null,
      },
    }
  );
}

async function expireRequestsAndConnections(now) {
  const [expiredRequests, expiredConnections] = await Promise.all([
    TravelRequest.updateMany(
      { status: 'SEARCHING', expiresAt: { $lte: now } },
      { $set: { status: 'EXPIRED' } }
    ),
    ConnectionRequest.updateMany(
      { status: 'PENDING', expiresAt: { $lte: now } },
      { $set: { status: 'EXPIRED' } }
    ),
  ]);

  return {
    expiredRequests: expiredRequests.modifiedCount || 0,
    expiredConnections: expiredConnections.modifiedCount || 0,
  };
}

async function cancelGroupFromLifecycle(groupId, options) {
  const {
    now,
    reason,
    requestTargetStatus,
    systemText,
    expectedWarningSentAt = null,
    requireWarning = true,
  } = options;

  const result = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const group = await TravelGroup.findById(groupId).session(session);
    if (!group || !['FORMING', 'READY'].includes(group.status)) {
      return null;
    }

    if (requireWarning) {
      if (!group.inactivityWarningSentAt || !group.autoCancelAt) {
        return null;
      }
      if (
        expectedWarningSentAt &&
        group.inactivityWarningSentAt.getTime() !== expectedWarningSentAt.getTime()
      ) {
        return null;
      }
      if (group.autoCancelAt.getTime() > now.getTime()) {
        return null;
      }
      if (group.lastActivityAt && group.lastActivityAt > group.inactivityWarningSentAt) {
        return null;
      }
    }

    const activeMembers = group.members.filter((m) => m.status === 'ACTIVE');
    const activeUserIds = activeMembers.map((m) => String(m.userId));
    const activeRequestIds = activeMembers.map((m) => m.travelRequestId).filter(Boolean);

    group.status = 'CANCELLED';
    group.willingToConnect = false;
    group.inactivityWarningSentAt = null;
    group.autoCancelAt = null;
    if (!group.journeyId) {
      group.cleanupAt = new Date(now.getTime() + LIFECYCLE_CONFIG.cancelledGroupRetentionMs);
    }
    await group.save(opts);

    if (activeRequestIds.length > 0) {
      await TravelRequest.updateMany(
        { _id: { $in: activeRequestIds }, status: 'MATCHED' },
        { $set: { status: requestTargetStatus } },
        opts
      );
    }

    await ConnectionRequest.updateMany(
      {
        status: 'PENDING',
        $or: [{ travelGroupId: group._id }, { sourceGroupId: group._id }],
      },
      { $set: { status: requestTargetStatus } },
      opts
    );

    const systemMessage = await createSystemMessage(group._id, systemText, session);
    return { group, activeUserIds, systemMessage };
  });

  if (!result) return false;

  const gid = String(groupId);
  emitToGroup(gid, 'chat:message', result.systemMessage);

  const payload = {
    groupId: gid,
    reason,
    status: result.group.status,
  };
  emitToGroup(gid, 'notification:group_updated', payload);
  for (const memberId of result.activeUserIds) {
    emitToUser(memberId, 'notification:group_updated', payload);
    leaveUserFromGroupRoom(memberId, gid);
  }

  return true;
}

async function issueKeepAliveWarning(group, now, { deadline, isSoloExpiring = false }) {
  const updated = await TravelGroup.findOneAndUpdate(
    {
      _id: group._id,
      status: group.status,
      inactivityWarningSentAt: null,
    },
    {
      $set: {
        inactivityWarningSentAt: now,
        autoCancelAt: deadline,
      },
    },
    { new: true }
  );

  if (!updated) return false;

  const canKeepAlive =
    !isSoloExpiring && (updated.keepAliveCount || 0) < LIFECYCLE_CONFIG.maxKeepAliveExtensions;
  const warningText = isSoloExpiring
    ? 'No riders matched yet. This group will automatically expire in 10 minutes.'
    : canKeepAlive
      ? 'No group activity detected for 60 minutes. Confirm Keep Alive within 10 minutes or this group will cancel.'
      : 'No group activity detected and maximum Keep Alive extensions are used. Start the journey or respond within 10 minutes before cancellation.';

  const systemMessage = await createSystemMessage(updated._id, warningText);
  const gid = String(updated._id);
  const activeUserIds = updated.members
    .filter((m) => m.status === 'ACTIVE')
    .map((m) => String(m.userId));

  const payload = {
    groupId: gid,
    reason: 'KEEP_ALIVE_WARNING',
    status: updated.status,
    autoCancelAt: updated.autoCancelAt,
    keepAliveCount: updated.keepAliveCount || 0,
    maxKeepAliveExtensions: LIFECYCLE_CONFIG.maxKeepAliveExtensions,
    canKeepAlive,
    isSoloExpiring,
  };

  emitToGroup(gid, 'chat:message', systemMessage);
  emitToGroup(gid, 'notification:group_updated', payload);
  for (const memberId of activeUserIds) {
    emitToUser(memberId, 'notification:group_updated', payload);
  }

  return true;
}

async function processPreTripGroups(now) {
  const stats = {
    closedFormingGroups: 0,
    keepAliveWarningsSent: 0,
    expiredSoloGroups: 0,
    cancelledInactiveGroups: 0,
  };

  const groups = await TravelGroup.find({
    status: { $in: ['FORMING', 'READY'] },
  });

  if (groups.length === 0) return stats;

  const allReqIds = [];
  for (const group of groups) {
    for (const member of group.members || []) {
      if (member.status === 'ACTIVE' && member.travelRequestId) {
        allReqIds.push(member.travelRequestId);
      }
    }
  }

  const reqDocs =
    allReqIds.length > 0
      ? await TravelRequest.find({ _id: { $in: allReqIds } }).select('expectedDeparture')
      : [];
  const requestDepartureMap = new Map(
    reqDocs.map((doc) => [String(doc._id), new Date(doc.expectedDeparture).getTime()])
  );

  for (const group of groups) {
    const activeMembers = (group.members || []).filter((m) => m.status === 'ACTIVE');
    const avgDepartureMs = computeGroupAverageDepartureMs(group, requestDepartureMap);
    const windowEndMs = Math.max(
      group.matchingWindowEndsAt ? group.matchingWindowEndsAt.getTime() : 0,
      avgDepartureMs
    );

    // 1. Solo / unmatched group: expire 30 min after departure window
    if (activeMembers.length <= 1 && !group.journeyId) {
      const soloExpireAtMs = windowEndMs + LIFECYCLE_CONFIG.soloGraceAfterWindowMs;
      const soloWarnAtMs = soloExpireAtMs - LIFECYCLE_CONFIG.confirmationWarningMs;

      if (now.getTime() >= soloExpireAtMs) {
        const cancelled = await cancelGroupFromLifecycle(group._id, {
          now,
          reason: 'GROUP_EXPIRED',
          requestTargetStatus: 'EXPIRED',
          systemText: 'No match found within 30 minutes of the departure window. Group expired.',
          requireWarning: false,
        });
        if (cancelled) stats.expiredSoloGroups += 1;
      } else if (!group.inactivityWarningSentAt && now.getTime() >= soloWarnAtMs) {
        const warned = await issueKeepAliveWarning(group, now, {
          deadline: new Date(soloExpireAtMs),
          isSoloExpiring: true,
        });
        if (warned) stats.keepAliveWarningsSent += 1;
      }
      continue;
    }

    // 2. Multi-member FORMING group: move FORMING -> READY once matching window closes
    if (
      group.status === 'FORMING' &&
      group.matchingWindowEndsAt &&
      group.matchingWindowEndsAt <= now
    ) {
      const moved = await TravelGroup.findOneAndUpdate(
        { _id: group._id, status: 'FORMING' },
        { $set: { status: 'READY', willingToConnect: false } },
        { new: true }
      );
      if (moved) {
        group.status = 'READY';
        group.willingToConnect = false;
        stats.closedFormingGroups += 1;
      }
    }

    // 3. Multi-member FORMING / READY inactivity check (ignore scheduled waiting time before departure)
    if (group.inactivityWarningSentAt && group.autoCancelAt) {
      if (now.getTime() >= group.autoCancelAt.getTime()) {
        const cancelled = await cancelGroupFromLifecycle(group._id, {
          now,
          reason: 'GROUP_CANCELLED_INACTIVITY',
          requestTargetStatus: 'CANCELLED',
          systemText: 'Group cancelled due to 60 minutes of inactivity and no Keep Alive confirmation.',
          expectedWarningSentAt: group.inactivityWarningSentAt,
          requireWarning: true,
        });
        if (cancelled) stats.cancelledInactiveGroups += 1;
      }
      continue;
    }

    const lastActivityMs = group.lastActivityAt
      ? group.lastActivityAt.getTime()
      : group.createdAt.getTime();
    const keepAliveUntilMs = group.keepAliveUntil ? group.keepAliveUntil.getTime() : 0;

    // Scheduled waiting time before avgDepartureMs does not count as inactivity
    const activeBaselineMs = Math.max(avgDepartureMs, lastActivityMs);
    const idleWarningAtMs = Math.max(
      activeBaselineMs + LIFECYCLE_CONFIG.inactivityTimeoutMs,
      keepAliveUntilMs
    );

    if (now.getTime() >= idleWarningAtMs) {
      const warned = await issueKeepAliveWarning(group, now, {
        deadline: new Date(now.getTime() + LIFECYCLE_CONFIG.confirmationWarningMs),
        isSoloExpiring: false,
      });
      if (warned) stats.keepAliveWarningsSent += 1;
    }
  }

  return stats;
}

async function processActiveJourneys(now) {
  const stats = {
    journeyStaleWarningsSent: 0,
    journeysMarkedNeedsConfirmation: 0,
  };

  // Never auto-check journeys where SOS was triggered
  const activeJourneys = await Journey.find({
    status: 'IN_PROGRESS',
    sosTriggeredAt: null,
  });

  for (const journey of activeJourneys) {
    // If GPS is disabled by all members, require manual completion (no stationary timeout)
    if (!journey.memberLocations || journey.memberLocations.length === 0) {
      continue;
    }

    const startedMs = journey.startedAt ? journey.startedAt.getTime() : journey.createdAt.getTime();
    const lastMovementMs = journey.lastMovementAt ? journey.lastMovementAt.getTime() : 0;
    const lastTripActivityMs = journey.lastTripActivityAt
      ? journey.lastTripActivityAt.getTime()
      : 0;
    const latestActivityMs = Math.max(startedMs, lastMovementMs, lastTripActivityMs);

    if (journey.staleWarningSentAt && journey.staleConfirmDeadlineAt) {
      if (
        now.getTime() >= journey.staleConfirmDeadlineAt.getTime() &&
        latestActivityMs <= journey.staleWarningSentAt.getTime()
      ) {
        const flagged = await Journey.findOneAndUpdate(
          {
            _id: journey._id,
            status: 'IN_PROGRESS',
            sosTriggeredAt: null,
            staleWarningSentAt: journey.staleWarningSentAt,
          },
          { $set: { status: 'NEEDS_CONFIRMATION' } },
          { new: true }
        );

        if (flagged) {
          stats.journeysMarkedNeedsConfirmation += 1;
          const group = await TravelGroup.findById(flagged.groupId).select('members');
          const activeUserIds = (group?.members || [])
            .filter((m) => m.status === 'ACTIVE')
            .map((m) => String(m.userId));

          const sysMsg = await createSystemMessage(
            flagged.groupId,
            'No GPS movement or trip response detected. Live location is paused—please confirm you are still riding or complete the trip.'
          );
          const payload = {
            journeyId: String(flagged._id),
            groupId: String(flagged.groupId),
            status: flagged.status,
            reason: 'JOURNEY_NEEDS_CONFIRMATION',
          };

          emitToGroup(flagged.groupId, 'chat:message', sysMsg);
          emitToGroup(flagged.groupId, 'journey:needs_confirmation', payload);
          emitToGroup(flagged.groupId, 'notification:group_updated', payload);
          for (const memberId of activeUserIds) {
            emitToUser(memberId, 'journey:needs_confirmation', payload);
          }
        }
      }
      continue;
    }

    if (now.getTime() - latestActivityMs >= LIFECYCLE_CONFIG.stationaryTimeoutMs) {
      const deadline = new Date(now.getTime() + LIFECYCLE_CONFIG.confirmationWarningMs);
      const warned = await Journey.findOneAndUpdate(
        {
          _id: journey._id,
          status: 'IN_PROGRESS',
          sosTriggeredAt: null,
          staleWarningSentAt: null,
        },
        {
          $set: {
            staleWarningSentAt: now,
            staleConfirmDeadlineAt: deadline,
          },
        },
        { new: true }
      );

      if (warned) {
        stats.journeyStaleWarningsSent += 1;
        const group = await TravelGroup.findById(warned.groupId).select('members');
        const activeUserIds = (group?.members || [])
          .filter((m) => m.status === 'ACTIVE')
          .map((m) => String(m.userId));

        const sysMsg = await createSystemMessage(
          warned.groupId,
          'Shared GPS location has been stationary for 60 minutes. Tap "Still riding" within 10 minutes or complete the trip.'
        );
        const payload = {
          journeyId: String(warned._id),
          groupId: String(warned.groupId),
          staleWarningSentAt: warned.staleWarningSentAt,
          staleConfirmDeadlineAt: warned.staleConfirmDeadlineAt,
        };

        emitToGroup(warned.groupId, 'chat:message', sysMsg);
        emitToGroup(warned.groupId, 'journey:stale_warning', payload);
        for (const memberId of activeUserIds) {
          emitToUser(memberId, 'journey:stale_warning', payload);
        }
      }
    }
  }

  return stats;
}

async function purgeExpiredCancelledGroups(now) {
  const purgeTargets = await TravelGroup.find({
    status: 'CANCELLED',
    journeyId: null,
    cleanupAt: { $ne: null, $lte: now },
  }).select('_id');

  if (purgeTargets.length === 0) {
    return { purgedCancelledGroups: 0 };
  }

  const purgeIds = purgeTargets.map((doc) => doc._id);
  const [deletedMessages, deletedConnections, deletedGroups] = await Promise.all([
    Message.deleteMany({ groupId: { $in: purgeIds } }),
    ConnectionRequest.deleteMany({
      $or: [{ travelGroupId: { $in: purgeIds } }, { sourceGroupId: { $in: purgeIds } }],
    }),
    TravelGroup.deleteMany({
      _id: { $in: purgeIds },
      status: 'CANCELLED',
      journeyId: null,
    }),
  ]);

  return {
    purgedCancelledGroups: deletedGroups.deletedCount || 0,
    purgedMessages: deletedMessages.deletedCount || 0,
    purgedConnections: deletedConnections.deletedCount || 0,
  };
}

/**
 * Authoritative central lifecycle sweep executed on backend schedule.
 */
async function processLifecycleSweep(now = new Date()) {
  const [reqStats, groupStats, journeyStats, purgeStats] = await Promise.all([
    expireRequestsAndConnections(now),
    processPreTripGroups(now),
    processActiveJourneys(now),
    purgeExpiredCancelledGroups(now),
  ]);

  return {
    ...reqStats,
    ...groupStats,
    ...journeyStats,
    ...purgeStats,
  };
}

/**
 * Any active member confirms Keep Alive (+30 min, up to 2 extensions).
 */
async function confirmKeepAlive(userId, groupId) {
  ensureValidId(groupId, 'groupId');

  const now = new Date();
  const extendedUntil = new Date(now.getTime() + LIFECYCLE_CONFIG.keepAliveExtensionMs);

  const result = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const group = await TravelGroup.findById(groupId).session(session);
    if (!group) {
      throw new AppError(404, 'Travel group not found', 'GROUP_NOT_FOUND');
    }

    if (!group.isActiveMember(userId)) {
      throw new AppError(403, 'Only active group members can keep the group alive', 'FORBIDDEN');
    }

    if (!['FORMING', 'READY'].includes(group.status)) {
      throw new AppError(
        409,
        'Keep Alive is only available while forming or waiting to start',
        'INVALID_GROUP_STATE'
      );
    }

    if ((group.keepAliveCount || 0) >= LIFECYCLE_CONFIG.maxKeepAliveExtensions) {
      throw new AppError(
        409,
        `Maximum of ${LIFECYCLE_CONFIG.maxKeepAliveExtensions} Keep Alive extensions reached`,
        'KEEP_ALIVE_LIMIT_REACHED'
      );
    }

    group.keepAliveCount = (group.keepAliveCount || 0) + 1;
    group.keepAliveUntil = extendedUntil;
    group.lastActivityAt = now;
    group.inactivityWarningSentAt = null;
    group.autoCancelAt = null;
    if (group.status === 'FORMING' && group.matchingWindowEndsAt < extendedUntil) {
      group.matchingWindowEndsAt = extendedUntil;
    }
    await group.save(opts);

    const actor = await User.findById(userId).select('name');
    const actorName = actor?.name || 'A rider';
    const systemMessage = await createSystemMessage(
      group._id,
      `${actorName} kept the group alive for +30 minutes (${group.keepAliveCount}/${LIFECYCLE_CONFIG.maxKeepAliveExtensions} extensions used).`,
      session
    );

    const activeUserIds = group.members
      .filter((m) => m.status === 'ACTIVE')
      .map((m) => String(m.userId));

    return { group, actorName, systemMessage, activeUserIds };
  });

  const gid = String(groupId);
  const payload = {
    groupId: gid,
    reason: 'GROUP_KEPT_ALIVE',
    status: result.group.status,
    actorId: String(userId),
    actorName: result.actorName,
    keepAliveCount: result.group.keepAliveCount,
    keepAliveUntil: result.group.keepAliveUntil,
  };

  emitToGroup(gid, 'chat:message', result.systemMessage);
  emitToGroup(gid, 'notification:group_updated', payload);
  for (const memberId of result.activeUserIds) {
    emitToUser(memberId, 'notification:group_updated', payload);
  }

  return { group: result.group };
}

/**
 * Any active member confirms the trip is still active (resets stationary warning / NEEDS_CONFIRMATION).
 */
async function confirmJourneyActive(userId, journeyId) {
  ensureValidId(journeyId, 'journeyId');

  const now = new Date();
  const result = await runWithOptionalTransaction(async (session) => {
    const opts = session ? { session } : {};
    const journey = await Journey.findById(journeyId).session(session);
    if (!journey) {
      throw new AppError(404, 'Journey not found', 'JOURNEY_NOT_FOUND');
    }

    const group = await TravelGroup.findById(journey.groupId).session(session);
    if (!group || !group.isActiveMember(userId)) {
      throw new AppError(403, 'Only active group members can confirm trip status', 'FORBIDDEN');
    }

    if (!['IN_PROGRESS', 'NEEDS_CONFIRMATION'].includes(journey.status)) {
      throw new AppError(
        409,
        'Trip activity can only be confirmed on an ongoing journey',
        'INVALID_JOURNEY_STATE'
      );
    }

    journey.status = 'IN_PROGRESS';
    journey.lastTripActivityAt = now;
    journey.staleWarningSentAt = null;
    journey.staleConfirmDeadlineAt = null;
    await journey.save(opts);

    const actor = await User.findById(userId).select('name');
    const actorName = actor?.name || 'A rider';
    const systemMessage = await createSystemMessage(
      group._id,
      `${actorName} confirmed the trip is still in progress.`,
      session
    );

    const activeUserIds = group.members
      .filter((m) => m.status === 'ACTIVE')
      .map((m) => String(m.userId));

    return { journey, actorName, systemMessage, activeUserIds };
  });

  const payload = {
    journeyId: String(result.journey._id),
    groupId: String(result.journey.groupId),
    status: result.journey.status,
    actorId: String(userId),
    actorName: result.actorName,
    reason: 'JOURNEY_CONFIRMED_ACTIVE',
  };

  emitToGroup(result.journey.groupId, 'chat:message', result.systemMessage);
  emitToGroup(result.journey.groupId, 'journey:confirmed_active', payload);
  emitToGroup(result.journey.groupId, 'notification:group_updated', payload);
  for (const memberId of result.activeUserIds) {
    emitToUser(memberId, 'journey:confirmed_active', payload);
  }

  return { journey: result.journey };
}

module.exports = {
  LIFECYCLE_CONFIG,
  computeGroupAverageDepartureMs,
  touchGroupActivity,
  touchJourneyActivity,
  processLifecycleSweep,
  confirmKeepAlive,
  confirmJourneyActive,
};

