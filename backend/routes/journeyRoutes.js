const express = require('express');
const journeyController = require('../controllers/journeyController');
const { requireVerifiedUser } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireVerifiedUser);

router.post('/start', journeyController.startJourney);
router.get('/group/:groupId', journeyController.getJourneyByGroup);
router.get('/:id', journeyController.getJourneyById);
router.patch('/:id/location', journeyController.updateLocation);
router.post('/:id/complete', journeyController.completeJourney);
router.post('/:id/cancel', journeyController.cancelJourney);

module.exports = router;

