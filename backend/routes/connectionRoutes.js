const express = require('express');
const connectionController = require('../controllers/connectionController');
const { requireCompletedRider } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireCompletedRider);

router.post('/', connectionController.createConnection);
router.get('/', connectionController.listMyConnections);
router.post('/:id/accept', connectionController.acceptConnection);
router.post('/:id/decline', connectionController.declineConnection);
router.post('/:id/cancel', connectionController.cancelConnection);
router.delete('/:id', connectionController.cancelConnection);

module.exports = router;

