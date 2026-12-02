const journeyService = require('../services/journeyService');

async function startJourney(req, res) {
  const journey = await journeyService.startJourney(req.user._id, req.body);

  res.status(201).json({
    success: true,
    data: { journey },
  });
}

async function updateLocation(req, res) {
  const result = await journeyService.updateMemberLocation(
    req.user._id,
    req.params.id,
    req.body
  );

  res.status(200).json({
    success: true,
    data: result,
  });
}

async function getJourneyById(req, res) {
  const journey = await journeyService.getJourneyById(req.user._id, req.params.id);

  res.status(200).json({
    success: true,
    data: { journey },
  });
}

async function getJourneyByGroup(req, res) {
  const journey = await journeyService.getJourneyByGroup(req.user._id, req.params.groupId);

  res.status(200).json({
    success: true,
    data: { journey },
  });
}

async function completeJourney(req, res) {
  const result = await journeyService.completeJourney(req.user._id, req.params.id);

  res.status(200).json({
    success: true,
    data: result,
  });
}

async function cancelJourney(req, res) {
  const result = await journeyService.cancelJourney(req.user._id, req.params.id);

  res.status(200).json({
    success: true,
    data: result,
  });
}

module.exports = {
  startJourney,
  updateLocation,
  getJourneyById,
  getJourneyByGroup,
  completeJourney,
  cancelJourney,
};

