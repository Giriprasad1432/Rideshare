const connectionService = require('../services/connectionService');

async function createConnection(req, res) {
  const connection = await connectionService.createConnection(req.user._id, req.body);

  res.status(201).json({
    success: true,
    data: { connection },
  });
}

async function listMyConnections(req, res) {
  const connections = await connectionService.listMyConnections(req.user._id, {
    status: req.query.status || 'PENDING',
  });

  res.status(200).json({
    success: true,
    data: { connections },
  });
}

async function acceptConnection(req, res) {
  const result = await connectionService.respondToConnection(
    req.user._id,
    req.params.id,
    'ACCEPT'
  );

  res.status(200).json({
    success: true,
    data: result,
  });
}

async function declineConnection(req, res) {
  const result = await connectionService.respondToConnection(
    req.user._id,
    req.params.id,
    'DECLINE'
  );

  res.status(200).json({
    success: true,
    data: result,
  });
}

async function cancelConnection(req, res) {
  const connection = await connectionService.cancelConnection(req.user._id, req.params.id);

  res.status(200).json({
    success: true,
    data: { connection },
  });
}

module.exports = {
  createConnection,
  listMyConnections,
  acceptConnection,
  declineConnection,
  cancelConnection,
};

