const { pool } = require('../config/db');

async function createAgent({ userId, vehicleType, vehicleNumber, licenseNumber, licenseDocUrl, idDocUrl, bankAccountNo, ifscCode }) {
  const result = await pool.query(
    `INSERT INTO delivery_agents
      (user_id, vehicle_type, vehicle_number, license_number, license_doc_url, id_doc_url, bank_account_no, ifsc_code)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
     RETURNING *`,
    [userId, vehicleType, vehicleNumber, licenseNumber, licenseDocUrl, idDocUrl, bankAccountNo, ifscCode]
  );
  return result.rows[0];
}

async function findByUserId(userId) {
  const result = await pool.query('SELECT * FROM delivery_agents WHERE user_id = $1', [userId]);
  return result.rows[0] || null;
}

async function findById(id) {
  const result = await pool.query('SELECT * FROM delivery_agents WHERE id = $1', [id]);
  return result.rows[0] || null;
}

async function setVerified(id, isVerified) {
  const result = await pool.query(
    'UPDATE delivery_agents SET is_verified = $1 WHERE id = $2 RETURNING *',
    [isVerified, id]
  );
  return result.rows[0];
}

async function setOnlineStatus(id, isOnline) {
  const result = await pool.query(
    'UPDATE delivery_agents SET is_online = $1 WHERE id = $2 RETURNING *',
    [isOnline, id]
  );
  return result.rows[0];
}

// Tracked separately from is_online — an agent stays "online" while on a
// delivery, but is_busy is what should actually exclude them from
// findAvailableAgents() and getAvailableOrders() candidate lists.
async function setBusyStatus(id, isBusy) {
  const result = await pool.query(
    'UPDATE delivery_agents SET is_busy = $1 WHERE id = $2 RETURNING *',
    [isBusy, id]
  );
  return result.rows[0];
}

async function updateLocation(id, lat, lng) {
  const result = await pool.query(
    'UPDATE delivery_agents SET current_lat = $1, current_lng = $2 WHERE id = $3 RETURNING *',
    [lat, lng, id]
  );
  return result.rows[0];
}

// Nearest-first candidate list for assignment. Verified + online + not already
// on a delivery. Distance is computed in JS (haversine) rather than in SQL —
// fine at this scale, and keeps the query portable if you ever move off Postgres.
async function findAvailableAgents() {
  const result = await pool.query(
    `SELECT * FROM delivery_agents WHERE is_verified = true AND is_online = true AND is_busy = false`
  );
  return result.rows;
}

async function incrementDeliveryCount(id) {
  await pool.query('UPDATE delivery_agents SET total_deliveries = total_deliveries + 1 WHERE id = $1', [id]);
}

async function updateRatingAverage(id, newAverage) {
  await pool.query('UPDATE delivery_agents SET rating = $1 WHERE id = $2', [newAverage, id]);
}

module.exports = {
  createAgent,
  findByUserId,
  findById,
  setVerified,
  setOnlineStatus,
  setBusyStatus,
  updateLocation,
  findAvailableAgents,
  incrementDeliveryCount,
  updateRatingAverage,
};
