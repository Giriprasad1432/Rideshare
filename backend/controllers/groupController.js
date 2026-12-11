const groupDiscoveryService = require('../services/groupDiscoveryService');
const groupService = require('../services/groupService');
const lifecycleService = require('../services/lifecycleService');

async function getAvailableGroups(req, res) {
  const groups = await groupDiscoveryService.listAvailableGroups(req.query);

  res.status(200).json({
    success: true,
    data: {
      viewerRole: req.auth.role,
      groups,
    },
  });
}

async function createGroup(req, res) {
  const group = await groupService.createGroupFromRequest(req.user._id, req.body);

  res.status(201).json({
    success: true,
    data: { group },
  });
}

async function getMyActiveGroup(req, res) {
  const group = await groupService.getMyActiveGroup(req.user._id);

  res.status(200).json({
    success: true,
    data: { group },
  });
}

async function getGroupById(req, res) {
  const group = await groupService.getGroupById(req.user._id, req.params.id);

  res.status(200).json({
    success: true,
    data: { group },
  });
}

async function leaveGroup(req, res) {
  const result = await groupService.leaveGroup(req.user._id, req.params.id, {
    reopenRequest: Boolean(req.body?.reopenRequest),
  });

  res.status(200).json({
    success: true,
    data: result,
  });
}

async function closeGroupMatching(req, res) {
  const group = await groupService.closeGroupMatching(req.user._id, req.params.id);

  res.status(200).json({
    success: true,
    data: { group },
  });
}

async function reopenGroupMatching(req, res) {
  const group = await groupService.reopenGroupMatching(req.user._id, req.params.id);

  res.status(200).json({
    success: true,
    data: { group },
  });
}

async function splitGroup(req, res) {
  const result = await groupService.splitGroup(req.user._id, req.params.id, req.body);

  res.status(200).json({
    success: true,
    data: result,
  });
}

async function checkInAtPickup(req, res) {
  const result = await groupService.checkInAtPickup(req.user._id, req.params.id, req.body);

  res.status(200).json({
    success: true,
    data: result,
  });
}

async function keepGroupAlive(req, res) {
  const result = await lifecycleService.confirmKeepAlive(req.user._id, req.params.id);

  res.status(200).json({
    success: true,
    data: result,
  });
}

module.exports = {
  getAvailableGroups,
  createGroup,
  getMyActiveGroup,
  getGroupById,
  leaveGroup,
  closeGroupMatching,
  reopenGroupMatching,
  splitGroup,
  checkInAtPickup,
  keepGroupAlive,
};
