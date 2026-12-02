const travelRequestService = require('../services/travelRequestService');
const {
  parseCreateTravelRequestPayload,
  parseUpdateTravelRequestPayload,
} = require('../validators/travelRequestValidator');

async function createRequest(req, res) {
  const payload = parseCreateTravelRequestPayload(req.body);
  const request = await travelRequestService.createRequest(req.user._id, payload);

  res.status(201).json({
    success: true,
    data: { request },
  });
}

async function getActiveRequest(req, res) {
  const request = await travelRequestService.getActiveRequest(req.user._id);

  res.status(200).json({
    success: true,
    data: { request },
  });
}

async function listMyRequests(req, res) {
  const requests = await travelRequestService.listUserRequests(req.user._id, {
    limit: req.query.limit,
  });

  res.status(200).json({
    success: true,
    data: { requests },
  });
}

async function getRequestById(req, res) {
  const request = await travelRequestService.getRequestById(req.user._id, req.params.id);

  res.status(200).json({
    success: true,
    data: { request },
  });
}

async function updateRequest(req, res) {
  const updates = parseUpdateTravelRequestPayload(req.body);
  const request = await travelRequestService.updateRequest(
    req.user._id,
    req.params.id,
    updates
  );

  res.status(200).json({
    success: true,
    data: { request },
  });
}

async function cancelRequest(req, res) {
  const result = await travelRequestService.cancelRequest(req.user._id, req.params.id);

  res.status(200).json({
    success: true,
    data: result,
  });
}

module.exports = {
  createRequest,
  getActiveRequest,
  listMyRequests,
  getRequestById,
  updateRequest,
  cancelRequest,
};

