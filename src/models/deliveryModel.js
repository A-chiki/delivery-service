const { pool } = require('../config/db');

async function createDelivery({ orderId, restaurantId, distanceKm, basePay, surgeBonus }) {
  const result = await pool.query(
    `INSERT INTO deliveries (order_id, restaurant_id, distance_km, base_pay, surge_bonus)
     VALUES ($1,$2,$3,$4,$5)
     RETURNING *`,
    [orderId, restaurantId, distanceKm, basePay, surgeBonus]
  );
  return result.rows[0];
}

async function findById(id) {
  const result = await pool.query('SELECT * FROM deliveries WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function findByOrderId(orderId) {
  const result = await pool.query('SELECT * FROM deliveries WHERE order_id = $1', [orderId]);
  return result.rows[0] || null;
}

// Deliveries waiting to be claimed — what getAvailableOrders() shows agents.
async function findPendingAssignment() {
  const result = await pool.query(
    `SELECT * FROM deliveries WHERE status = 'PENDING_ASSIGNMENT' ORDER BY created_at ASC`
  );
  return result.rows;
}

// The delivery an agent is currently working, if any — used to decide
// whether a location update should be broadcast to a customer.
async function findActiveForAgent(agentId) {
  const result = await pool.query(
    `SELECT * FROM deliveries WHERE agent_id = $1 AND status IN ('ASSIGNED','PICKED_UP') LIMIT 1`,
    [agentId]
  );
  return result.rows[0] || null;
}

async function assignAgent(deliveryId, agentId) {
  const result = await pool.query(
    `UPDATE deliveries SET agent_id = $1, status = 'ASSIGNED', assigned_at = NOW()
     WHERE id = $2 RETURNING *`,
    [agentId, deliveryId]
  );
  return result.rows[0];
}

async function setPickupOtp(deliveryId, otp) {
  await pool.query('UPDATE deliveries SET pickup_otp = $1 WHERE id = $2', [otp, deliveryId]);
}

async function setDeliveryOtp(deliveryId, otp) {
  await pool.query('UPDATE deliveries SET delivery_otp = $1 WHERE id = $2', [otp, deliveryId]);
}

async function markPickedUp(deliveryId) {
  const result = await pool.query(
    `UPDATE deliveries SET status = 'PICKED_UP', picked_up_at = NOW() WHERE id = $1 RETURNING *`,
    [deliveryId]
  );
  return result.rows[0];
}

async function markDelivered(deliveryId, tip = 0) {
  const result = await pool.query(
    `UPDATE deliveries SET status = 'DELIVERED', delivered_at = NOW(), tip = $1 WHERE id = $2 RETURNING *`,
    [tip, deliveryId]
  );
  return result.rows[0];
}

async function markCancelled(deliveryId) {
  const result = await pool.query(
    `UPDATE deliveries SET status = 'CANCELLED' WHERE id = $1 RETURNING *`,
    [deliveryId]
  );
  return result.rows[0];
}

async function findEarningsByAgent(agentId, fromDate, toDate) {
  const result = await pool.query(
    `SELECT id, order_id, base_pay, surge_bonus, tip, delivered_at
     FROM deliveries
     WHERE agent_id = $1 AND status = 'DELIVERED' AND delivered_at BETWEEN $2 AND $3
     ORDER BY delivered_at DESC`,
    [agentId, fromDate, toDate]
  );
  return result.rows;
}

// Analytics: platform-wide delivery stats for a date range — used by the
// admin-facing analytics endpoints, not by individual agents.
async function findAnalyticsSummary(fromDate, toDate) {
  const result = await pool.query(
    `SELECT
       COUNT(*) FILTER (WHERE status = 'DELIVERED') AS completed_count,
       COUNT(*) FILTER (WHERE status = 'CANCELLED') AS cancelled_count,
       COALESCE(AVG(EXTRACT(EPOCH FROM (delivered_at - assigned_at))/60), 0) AS avg_delivery_minutes,
       COALESCE(SUM(base_pay + surge_bonus + tip) FILTER (WHERE status = 'DELIVERED'), 0) AS total_payout
     FROM deliveries
     WHERE created_at BETWEEN $1 AND $2`,
    [fromDate, toDate]
  );
  return result.rows[0];
}

module.exports = {
  createDelivery,
  findById,
  findByOrderId,
  findPendingAssignment,
  findActiveForAgent,
  assignAgent,
  setPickupOtp,
  setDeliveryOtp,
  markPickedUp,
  markDelivered,
  markCancelled,
  findEarningsByAgent,
  findAnalyticsSummary,
};
