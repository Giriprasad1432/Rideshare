const express = require('express');
const travelRequestController = require('../controllers/travelRequestController');
const { requireCompletedRider } = require('../middleware/authMiddleware');

const router = express.Router();

router.use(requireCompletedRider);

router.post('/', travelRequestController.createRequest);
router.get('/active', travelRequestController.getActiveRequest);
router.get('/history', travelRequestController.listMyRequests);
router.get('/:id', travelRequestController.getRequestById);
router.patch('/:id', travelRequestController.updateRequest);
router.post('/:id/cancel', travelRequestController.cancelRequest);
router.delete('/:id', travelRequestController.cancelRequest);

module.exports = router;

