const TravelRequest = require('../models/TravelRequest');
const matchingService = require('../services/matchingService');
const travelRequestService = require('../services/travelRequestService');
const AppError = require('../utils/AppError');

async function getMySuggestions(req, res) {
  await travelRequestService.expireStaleRequestsForUser(req.user._id);

  const activeRequest = await TravelRequest.findOne({
    createdBy: req.user._id,
    status: 'SEARCHING',
  });

  if (!activeRequest) {
    throw new AppError(
      404,
      'No active SEARCHING travel request found',
      'NO_SEARCHING_REQUEST'
    );
  }

  const matches = await matchingService.findMatchesForRequest(activeRequest, {
    pickupRadiusMeters: req.query.pickupRadiusMeters,
    destinationRadiusMeters: req.query.destinationRadiusMeters,
  });

  res.status(200).json({
    success: true,
    data: matches,
  });
}

async function getGroupSuggestions(req, res) {
  const matches = await matchingService.findMatchesForGroup(
    req.params.groupId,
    req.user._id,
    {
      pickupRadiusMeters: req.query.pickupRadiusMeters,
      destinationRadiusMeters: req.query.destinationRadiusMeters,
    }
  );

  res.status(200).json({
    success: true,
    data: matches,
  });
}

module.exports = {
  getMySuggestions,
  getGroupSuggestions,
};

