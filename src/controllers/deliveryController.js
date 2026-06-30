const agentModel = require('../models/agentModel');
const deliveryModel = require('../models/deliveryModel');
const ratingModel = require('../models/ratingModel');
const { publishEvent } = require('../kafka/producer');
const orderClient = require('../services/orderClient');
const { distanceKm } = require('../services/payCalculator');
const jwt = require('jsonwebtoken');

// ---------- DEV-ONLY: standalone login for demoing the frontend ----------
// In the real merged system, tokens come from user-service's /api/auth/login.
// This exists ONLY so this repo's frontend is clickable on its own, before
// it's wired into the rest of QuickBowl. Never expose this in production —
// it lets anyone mint a valid delivery_agent token for any user id.
async function devLogin(req, res, next) {
  if (process.env.NODE_ENV === 'production') {
    return res.status(404).json({ success: false, message: 'Not found' });
  }
  try {
    const { userId, email } = req.body;
    if (!userId || !email) {
      return res.status(400).json({ success: false, message: 'userId and email are required' });
    }
    const token = jwt.sign({ id: userId, email, role: 'delivery_agent' }, process.env.JWT_SECRET, {
      expiresIn: '7d',
    });
    res.json({ success: true, message: 'Dev token issued — not for production use', data: { token } });
  } catch (err) {
    next(err);
  }
}

// ---------- 1. Registration & Verification ----------

async function register(req, res, next) {
  try {
    const { vehicleType, vehicleNumber, licenseNumber, licenseDocUrl, idDocUrl, bankAccountNo, ifscCode } = req.body;

    if (!vehicleType || !licenseNumber) {
      return res.status(400).json({ success: false, message: 'vehicleType and licenseNumber are required' });
    }

    const existing = await agentModel.findByUserId(req.user.id);
    if (existing) {
      return res.status(409).json({ success: false, message: 'Already registered as a delivery agent' });
    }

    // is_verified defaults to false in the schema — an admin (or an automated
    // document-check step, later) has to flip it before the agent can go online.
    const agent = await agentModel.createAgent({
      userId: req.user.id,
      vehicleType,
      vehicleNumber,
      licenseNumber,
      licenseDocUrl,
      idDocUrl,
      bankAccountNo,
      ifscCode,
    });

    res.status(201).json({ success: true, message: 'Registration submitted, pending verification', data: agent });
  } catch (err) {
    next(err);
  }
}

async function getMyProfile(req, res, next) {
  try {
    const agent = await agentModel.findByUserId(req.user.id);
    if (!agent) return res.status(404).json({ success: false, message: 'Not registered as a delivery agent' });
    res.json({ success: true, data: agent });
  } catch (err) {
    next(err);
  }
}

// Admin-only — flips is_verified. In a real rollout this would sit behind an
// admin-role check; for now it's a separate route you can lock down later.
async function verifyAgent(req, res, next) {
  try {
    const agent = await agentModel.setVerified(req.params.id, true);
    if (!agent) return res.status(404).json({ success: false, message: 'Agent not found' });
    res.json({ success: true, message: 'Agent verified', data: agent });
  } catch (err) {
    next(err);
  }
}

// ---------- 2. Going Online ----------

async function setOnlineStatus(req, res, next) {
  try {
    const { isOnline } = req.body;
    const agent = await agentModel.findByUserId(req.user.id);
    if (!agent) return res.status(404).json({ success: false, message: 'Not registered as a delivery agent' });

    if (!agent.is_verified) {
      return res.status(403).json({ success: false, message: 'Cannot go online until verified' });
    }

    const updated = await agentModel.setOnlineStatus(agent.id, !!isOnline);
    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

async function updateLocation(req, res, next) {
  try {
    const { lat, lng } = req.body;
    if (lat === undefined || lng === undefined) {
      return res.status(400).json({ success: false, message: 'lat and lng are required' });
    }

    const agent = await agentModel.findByUserId(req.user.id);
    if (!agent) return res.status(404).json({ success: false, message: 'Not registered as a delivery agent' });

    const updated = await agentModel.updateLocation(agent.id, lat, lng);

    // Push the agent's live position into the customer's existing Socket.io
    // room (user_<id>), reusing notification-service's real-time channel
    // rather than building a second one. This only fires if the agent is
    // currently on an active delivery.
    const activeDelivery = await deliveryModel.findActiveForAgent(agent.id);
    if (activeDelivery) {
      await publishEvent('delivery.location.updated', {
        type: 'delivery_location_updated',
        deliveryId: activeDelivery.id,
        orderId: activeDelivery.order_id,
        lat,
        lng,
      });
    }

    res.json({ success: true, data: updated });
  } catch (err) {
    next(err);
  }
}

// ---------- 3. Order Assignment ----------

// Pulls a ranked list of pending deliveries near the agent's current
// location — "claim from a list" rather than auto-push, per the incremental
// build order discussed earlier.
async function getAvailableOrders(req, res, next) {
  try {
    const agent = await agentModel.findByUserId(req.user.id);
    if (!agent) return res.status(404).json({ success: false, message: 'Not registered as a delivery agent' });
    if (!agent.is_online) return res.status(403).json({ success: false, message: 'Go online to see available orders' });

    const pending = await deliveryModel.findPendingAssignment();

    // restaurant_id is the only restaurant reference stored on a delivery
    // (lat/lng live in restaurant-service's own Mongo store, not duplicated
    // here) — so ranking by distance means a live lookup per restaurant,
    // deduplicated so we don't hit restaurant-service once per delivery.
    const locationCache = new Map();
    const ranked = [];

    for (const d of pending) {
      let loc = locationCache.get(d.restaurant_id);
      if (loc === undefined) {
        try {
          loc = await orderClient.getRestaurantLocation(d.restaurant_id);
        } catch (err) {
          loc = null; // restaurant lookup failing shouldn't hide the order entirely
        }
        locationCache.set(d.restaurant_id, loc);
      }

      const distance =
        loc?.lat && agent.current_lat
          ? distanceKm(agent.current_lat, agent.current_lng, loc.lat, loc.lng)
          : null;

      ranked.push({ ...d, distance_to_restaurant: distance });
    }

    ranked.sort((a, b) => (a.distance_to_restaurant ?? 999) - (b.distance_to_restaurant ?? 999));

    res.json({ success: true, data: ranked });
  } catch (err) {
    next(err);
  }
}

// Used by the dashboard frontend on load, so an in-progress delivery
// survives a page refresh rather than being lost from browser state.
async function getMyActiveDelivery(req, res, next) {
  try {
    const agent = await agentModel.findByUserId(req.user.id);
    if (!agent) return res.status(404).json({ success: false, message: 'Not registered as a delivery agent' });

    const active = await deliveryModel.findActiveForAgent(agent.id);
    res.json({ success: true, data: active || null });
  } catch (err) {
    next(err);
  }
}

// ---------- 4. Rider Accepts Order ----------

async function acceptDelivery(req, res, next) {
  try {
    const agent = await agentModel.findByUserId(req.user.id);
    if (!agent) return res.status(404).json({ success: false, message: 'Not registered as a delivery agent' });
    if (!agent.is_verified) return res.status(403).json({ success: false, message: 'Account not verified' });

    const delivery = await deliveryModel.findById(req.params.id);
    if (!delivery) return res.status(404).json({ success: false, message: 'Delivery not found' });
    if (delivery.status !== 'PENDING_ASSIGNMENT') {
      return res.status(409).json({ success: false, message: 'Delivery already assigned or completed' });
    }

    const assigned = await deliveryModel.assignAgent(delivery.id, agent.id);
    await agentModel.setBusyStatus(agent.id, true);

    // Generate a pickup OTP now, so the restaurant can show/share it with
    // the agent at handoff — same pattern Zomato/Swiggy use to confirm
    // the right person picked up the right order.
    const pickupOtp = String(Math.floor(100000 + Math.random() * 900000)).slice(0, 4);
    await deliveryModel.setPickupOtp(delivery.id, pickupOtp);

    await publishEvent('delivery.assigned', {
      type: 'delivery_assigned',
      deliveryId: delivery.id,
      orderId: delivery.order_id,
      agentId: agent.id,
    });

    try {
      await orderClient.updateOrderStatus(delivery.order_id, 'OUT_FOR_DELIVERY', req.headers.authorization);
    } catch (err) {
      // Non-fatal — same philosophy as every other cross-service call in
      // this system: the assignment itself already succeeded and was saved.
      console.warn('Could not update order-service status:', err.message);
    }

    res.json({ success: true, message: 'Delivery accepted', data: assigned });
  } catch (err) {
    next(err);
  }
}

// ---------- 5. Pickup Verification ----------

async function verifyPickup(req, res, next) {
  try {
    const { otp } = req.body;
    const delivery = await deliveryModel.findById(req.params.id);
    if (!delivery) return res.status(404).json({ success: false, message: 'Delivery not found' });

    if (delivery.status !== 'ASSIGNED') {
      return res.status(409).json({ success: false, message: 'Delivery is not awaiting pickup' });
    }
    if (!otp || otp !== delivery.pickup_otp) {
      return res.status(400).json({ success: false, message: 'Incorrect pickup OTP' });
    }

    const updated = await deliveryModel.markPickedUp(delivery.id);

    // Generate the second OTP here (rather than at assignment time) so it's
    // freshly issued right as the trip starts.
    const deliveryOtp = String(Math.floor(100000 + Math.random() * 900000)).slice(0, 4);
    await deliveryModel.setDeliveryOtp(delivery.id, deliveryOtp);

    await publishEvent('delivery.picked_up', {
      type: 'delivery_picked_up',
      deliveryId: delivery.id,
      orderId: delivery.order_id,
    });

    res.json({ success: true, message: 'Pickup verified', data: updated });
  } catch (err) {
    next(err);
  }
}

// ---------- 6. Delivery Confirmation ----------

async function confirmDelivery(req, res, next) {
  try {
    const { otp, tip = 0 } = req.body;
    const delivery = await deliveryModel.findById(req.params.id);
    if (!delivery) return res.status(404).json({ success: false, message: 'Delivery not found' });

    if (delivery.status !== 'PICKED_UP') {
      return res.status(409).json({ success: false, message: 'Delivery has not been picked up yet' });
    }
    if (!otp || otp !== delivery.delivery_otp) {
      return res.status(400).json({ success: false, message: 'Incorrect delivery OTP' });
    }

    const updated = await deliveryModel.markDelivered(delivery.id, tip);
    await agentModel.incrementDeliveryCount(delivery.agent_id);
    await agentModel.setBusyStatus(delivery.agent_id, false);

    await publishEvent('delivery.completed', {
      type: 'delivery_completed',
      deliveryId: delivery.id,
      orderId: delivery.order_id,
      agentId: delivery.agent_id,
    });

    try {
      await orderClient.updateOrderStatus(delivery.order_id, 'DELIVERED', req.headers.authorization);
    } catch (err) {
      console.warn('Could not update order-service status:', err.message);
    }

    res.json({ success: true, message: 'Delivery confirmed', data: updated });
  } catch (err) {
    next(err);
  }
}

// ---------- 7. Earnings ----------

async function getEarnings(req, res, next) {
  try {
    const agent = await agentModel.findByUserId(req.user.id);
    if (!agent) return res.status(404).json({ success: false, message: 'Not registered as a delivery agent' });

    const period = req.query.period || 'week'; // 'day' | 'week' | 'month'
    const toDate = new Date();
    const fromDate = new Date();
    if (period === 'day') fromDate.setDate(toDate.getDate() - 1);
    else if (period === 'month') fromDate.setMonth(toDate.getMonth() - 1);
    else fromDate.setDate(toDate.getDate() - 7);

    const rows = await deliveryModel.findEarningsByAgent(agent.id, fromDate, toDate);

    const totalEarning = rows.reduce(
      (sum, r) => sum + Number(r.base_pay) + Number(r.surge_bonus) + Number(r.tip),
      0
    );

    res.json({
      success: true,
      data: {
        period,
        totalDeliveries: rows.length,
        totalEarning: Math.round(totalEarning * 100) / 100,
        deliveries: rows,
      },
    });
  } catch (err) {
    next(err);
  }
}

// ---------- 8. Rating System ----------

async function rateDelivery(req, res, next) {
  try {
    const { rating, comment } = req.body;
    if (!rating || rating < 1 || rating > 5) {
      return res.status(400).json({ success: false, message: 'rating must be between 1 and 5' });
    }

    const delivery = await deliveryModel.findById(req.params.id);
    if (!delivery) return res.status(404).json({ success: false, message: 'Delivery not found' });
    if (delivery.status !== 'DELIVERED') {
      return res.status(409).json({ success: false, message: 'Can only rate a completed delivery' });
    }

    const already = await ratingModel.alreadyRated(delivery.id);
    if (already) return res.status(409).json({ success: false, message: 'Delivery already rated' });

    const created = await ratingModel.createRating({
      deliveryId: delivery.id,
      agentId: delivery.agent_id,
      rating,
      comment,
    });

    const { avg_rating } = await ratingModel.findAverageForAgent(delivery.agent_id);
    await agentModel.updateRatingAverage(delivery.agent_id, avg_rating);

    res.status(201).json({ success: true, data: created });
  } catch (err) {
    next(err);
  }
}

// ---------- 9. Analytics ----------

// Platform-wide view, not a single agent's — intended for an admin dashboard.
async function getAnalytics(req, res, next) {
  try {
    const toDate = req.query.to ? new Date(req.query.to) : new Date();
    const fromDate = req.query.from ? new Date(req.query.from) : new Date(toDate - 7 * 24 * 60 * 60 * 1000);

    const summary = await deliveryModel.findAnalyticsSummary(fromDate, toDate);
    res.json({ success: true, data: summary });
  } catch (err) {
    next(err);
  }
}

module.exports = {
  devLogin,
  register,
  getMyProfile,
  verifyAgent,
  setOnlineStatus,
  updateLocation,
  getAvailableOrders,
  getMyActiveDelivery,
  acceptDelivery,
  verifyPickup,
  confirmDelivery,
  getEarnings,
  rateDelivery,
  getAnalytics,
};
