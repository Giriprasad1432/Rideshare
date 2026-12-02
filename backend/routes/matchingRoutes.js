const express = require('express');
const matchingController = require('../controllers/matchingController');
const { requireVerifiedUser } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireVerifiedUser);

router.get('/suggestions', matchingController.getMySuggestions);
router.get('/groups/:groupId/suggestions', matchingController.getGroupSuggestions);

module.exports = router;

