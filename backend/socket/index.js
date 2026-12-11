const { Server } = require('socket.io');
const mongoose = require('mongoose');
const User = require('../models/User');
const TravelGroup = require('../models/TravelGroup');
const tokenService = require('../services/tokenService');
const messageService = require('../services/messageService');
const journeyService = require('../services/journeyService');
const { getCorsOptions } = require('../config/network');
const { setIO, getIO, userRoom, groupRoom, emitToUser, emitToGroup } = require('./emitter');

const LOCATION_MIN_INTERVAL_MS = 1000;

function extractSocketToken(socket) {
  const authToken = socket.handshake.auth?.token;
  if (typeof authToken === 'string' && authToken.trim()) {
    return authToken.replace(/^Bearer\s+/i, '').trim();
  }

  const header = socket.handshake.headers?.authorization;
  if (typeof header === 'string' && header.startsWith('Bearer ')) {
    return header.slice(7).trim();
  }

  return null;
}

function initSocketServer(httpServer) {
  const io = new Server(httpServer, {
    cors: getCorsOptions(),
  });
  setIO(io);
  const lastLocationEmitByKey = new Map();

  // Authenticate verified users only (guests cannot connect to Socket.IO)
  io.use(async (socket, next) => {
    try {
      const token = extractSocketToken(socket);
      if (!token) {
        return next(new Error('Authentication required'));
      }

      const payload = tokenService.verifyAccessToken(token);
      const user = await User.findById(payload.sub).select('+passwordHash');

      if (!user || !user.isActive || !user.emailVerified || !user.phone || !user.passwordHash) {
        return next(new Error('Completed account with verified email, phone, and password required'));
      }

      socket.user = user;
      socket.userId = String(user._id);
      return next();
    } catch {
      return next(new Error('Invalid or expired access token'));
    }
  });

  io.on('connection', async (socket) => {
    socket.join(userRoom(socket.userId));

    try {
      const activeGroup = await TravelGroup.findActiveGroupForUser(socket.userId);
      if (activeGroup) {
        socket.join(groupRoom(activeGroup._id));
      }
    } catch (error) {
      console.error('Socket auto-join group error:', error.message);
    }

    socket.on('group:join', async (payload = {}, ack) => {
      try {
        const { groupId } = payload;
        if (!mongoose.isValidObjectId(groupId)) {
          throw new Error('Invalid groupId');
        }
        const group = await TravelGroup.findById(groupId);
        if (!group || !group.isActiveMember(socket.userId)) {
          throw new Error('Not authorized for this group');
        }
        await socket.join(groupRoom(group._id));
        if (typeof ack === 'function') {
          ack({ ok: true, groupId: String(group._id) });
        }
      } catch (error) {
        if (typeof ack === 'function') {
          ack({ ok: false, error: error.message });
        }
      }
    });

    socket.on('group:leave', async (payload = {}, ack) => {
      if (payload.groupId) {
        await socket.leave(groupRoom(payload.groupId));
      }
      if (typeof ack === 'function') {
        ack({ ok: true });
      }
    });

    socket.on('chat:send', async (payload = {}, ack) => {
      try {
        const message = await messageService.sendTextMessage(
          socket.userId,
          payload.groupId,
          payload.text
        );
        emitToGroup(payload.groupId, 'chat:message', message);

        if (typeof ack === 'function') {
          ack({ ok: true, message });
        }
      } catch (error) {
        if (typeof ack === 'function') {
          ack({
            ok: false,
            error: error.message,
            code: error.code || 'CHAT_SEND_FAILED',
          });
        }
      }
    });

    socket.on('journey:location', async (payload = {}, ack) => {
      try {
        const throttleKey = `${socket.userId}:${String(payload.journeyId || '')}`;
        const now = Date.now();
        const prev = lastLocationEmitByKey.get(throttleKey) || 0;
        if (now - prev < LOCATION_MIN_INTERVAL_MS) {
          if (typeof ack === 'function') {
            ack({ ok: true, throttled: true });
          }
          return;
        }
        lastLocationEmitByKey.set(throttleKey, now);

        const result = await journeyService.updateMemberLocation(
          socket.userId,
          payload.journeyId,
          payload
        );
        if (typeof ack === 'function') {
          ack({ ok: true, locationUpdate: result.locationUpdate });
        }
      } catch (error) {
        if (typeof ack === 'function') {
          ack({
            ok: false,
            error: error.message,
            code: error.code || 'LOCATION_UPDATE_FAILED',
          });
        }
      }
    });

    socket.on('disconnect', () => {
      const prefix = `${socket.userId}:`;
      for (const key of lastLocationEmitByKey.keys()) {
        if (key.startsWith(prefix)) {
          lastLocationEmitByKey.delete(key);
        }
      }
    });

    socket.on('journey:stop_location', async (payload = {}, ack) => {
      try {
        const result = await journeyService.stopSharingLocation(
          socket.userId,
          payload.journeyId
        );
        if (typeof ack === 'function') {
          ack({ ok: true, locationUpdate: result.locationUpdate });
        }
      } catch (error) {
        if (typeof ack === 'function') {
          ack({
            ok: false,
            error: error.message,
            code: error.code || 'STOP_LOCATION_FAILED',
          });
        }
      }
    });
  });

  return io;
}

module.exports = {
  initSocketServer,
  getIO,
  emitToUser,
  emitToGroup,
};
