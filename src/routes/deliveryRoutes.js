const express = require('express');
const router = express.Router();
const { protect, requireDeliveryAgent } = require('../middleware/authMiddleware');
const ctrl = require('../controllers/deliveryController');

// ---- DEV ONLY: standalone frontend demo login (see controller comment) ----
router.post('/dev-login', ctrl.devLogin);

// ---- 1. Registration & Verification ----
router.post('/register', protect, ctrl.register);
router.get('/me', protect, requireDeliveryAgent, ctrl.getMyProfile);
router.patch('/:id/verify', protect, ctrl.verifyAgent); // TODO: lock to admin role once that exists

// ---- 2. Going Online ----
router.patch('/status', protect, requireDeliveryAgent, ctrl.setOnlineStatus);
router.patch('/location', protect, requireDeliveryAgent, ctrl.updateLocation);

// ---- 3. Order Assignment ----
router.get('/orders/available', protect, requireDeliveryAgent, ctrl.getAvailableOrders);
router.get('/active', protect, requireDeliveryAgent, ctrl.getMyActiveDelivery);

// ---- 4. Rider Accepts Order ----
router.post('/:id/accept', protect, requireDeliveryAgent, ctrl.acceptDelivery);

// ---- 5. Pickup Verification ----
router.post('/:id/verify-pickup', protect, requireDeliveryAgent, ctrl.verifyPickup);

// ---- 6. Delivery Confirmation ----
router.post('/:id/confirm-delivery', protect, requireDeliveryAgent, ctrl.confirmDelivery);

// ---- 7. Earnings ----
router.get('/earnings', protect, requireDeliveryAgent, ctrl.getEarnings);

// ---- 8. Rating System ----
// Intentionally NOT requireDeliveryAgent — a customer rates the agent,
// so any authenticated user should be able to call this.
router.post('/:id/rate', protect, ctrl.rateDelivery);

// ---- 9. Analytics ----
router.get('/analytics', protect, ctrl.getAnalytics); // TODO: lock to admin role once that exists

module.exports = router;
