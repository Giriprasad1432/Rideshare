const express = require('express');
const matchingController = require('../controllers/matchingController');
const { requireCompletedRider } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireCompletedRider);

router.get('/suggestions', matchingController.getMySuggestions);
router.get('/groups/:groupId/suggestions', matchingController.getGroupSuggestions);

module.exports = router;

