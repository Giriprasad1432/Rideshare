const express = require('express');
const journeyController = require('../controllers/journeyController');
const { requireCompletedRider } = require('../middleware/authMiddleware');
const { guestBrowseLimiter } = require('../middleware/rateLimiters');

const router = express.Router();

// Public anonymized live trip share endpoint (unguessable token required)
router.get('/shared/:token', guestBrowseLimiter, journeyController.getSharedTrip);

router.use(requireCompletedRider);

router.post('/start', journeyController.startJourney);
router.get('/group/:groupId', journeyController.getJourneyByGroup);
router.get('/:id', journeyController.getJourneyById);
router.patch('/:id/location', journeyController.updateLocation);
router.delete('/:id/location', journeyController.stopLocationSharing);
router.post('/:id/sos', journeyController.sendSosAlert);
router.post('/:id/share', journeyController.createShareLink);
router.delete('/:id/share', journeyController.revokeShareLinks);
router.post('/:id/confirm-active', journeyController.confirmActiveJourney);
router.post('/:id/complete', journeyController.completeJourney);
router.post('/:id/cancel', journeyController.cancelJourney);

module.exports = router;
