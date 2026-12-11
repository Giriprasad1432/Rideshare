const express = require('express');
const groupController = require('../controllers/groupController');
const messageController = require('../controllers/messageController');
const { allowGuestOrUser, requireCompletedRider } = require('../middleware/authMiddleware');
const { guestBrowseLimiter } = require('../middleware/rateLimiters');

const router = express.Router();

// Public/guest-accessible discovery endpoint
router.get(
  '/available',
  guestBrowseLimiter,
  allowGuestOrUser,
  groupController.getAvailableGroups
);

// Verified-user group lifecycle endpoints
router.use(requireCompletedRider);

router.post('/', groupController.createGroup);
router.get('/my', groupController.getMyActiveGroup);
router.get('/:id', groupController.getGroupById);
router.post('/:id/leave', groupController.leaveGroup);
router.patch('/:id/close-matching', groupController.closeGroupMatching);
router.patch('/:id/reopen-matching', groupController.reopenGroupMatching);
router.post('/:id/keep-alive', groupController.keepGroupAlive);
router.post('/:id/checkin', groupController.checkInAtPickup);
router.post('/:id/split', groupController.splitGroup);
router.get('/:id/messages', messageController.getGroupMessages);
router.post('/:id/messages', messageController.postGroupMessage);

module.exports = router;
