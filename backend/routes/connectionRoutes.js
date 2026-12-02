const express = require('express');
const connectionController = require('../controllers/connectionController');
const { requireVerifiedUser } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireVerifiedUser);

router.post('/', connectionController.createConnection);
router.get('/', connectionController.listMyConnections);
router.post('/:id/accept', connectionController.acceptConnection);
router.post('/:id/decline', connectionController.declineConnection);
router.post('/:id/cancel', connectionController.cancelConnection);
router.delete('/:id', connectionController.cancelConnection);

module.exports = router;

