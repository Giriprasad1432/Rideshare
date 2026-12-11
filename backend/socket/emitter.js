let ioInstance = null;

function setIO(io) {
  ioInstance = io;
}

function getIO() {
  return ioInstance;
}

function userRoom(userId) {
  return `user:${String(userId)}`;
}

function groupRoom(groupId) {
  return `group:${String(groupId)}`;
}

function emitToUser(userId, event, payload) {
  if (!ioInstance || !userId) {
    return;
  }
  ioInstance.to(userRoom(userId)).emit(event, payload);
}

function emitToGroup(groupId, event, payload) {
  if (!ioInstance || !groupId) {
    return;
  }
  ioInstance.to(groupRoom(groupId)).emit(event, payload);
}

/**
 * Removes all active sockets belonging to a user from a group's Socket.IO room.
 */
function leaveUserFromGroupRoom(userId, groupId) {
  if (!ioInstance || !userId || !groupId) {
    return;
  }
  ioInstance.in(userRoom(userId)).socketsLeave(groupRoom(groupId));
}

module.exports = {
  setIO,
  getIO,
  userRoom,
  groupRoom,
  emitToUser,
  emitToGroup,
  leaveUserFromGroupRoom,
};

