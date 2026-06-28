const { pool } = require('../config/db');

async function createRating({ deliveryId, agentId, rating, comment }) {
  const result = await pool.query(
    `INSERT INTO agent_ratings (delivery_id, agent_id, rating, comment)
     VALUES ($1,$2,$3,$4) RETURNING *`,
    [deliveryId, agentId, rating, comment]
  );
  return result.rows[0];
}

async function findAverageForAgent(agentId) {
  const result = await pool.query(
    'SELECT COALESCE(AVG(rating), 5.0) AS avg_rating, COUNT(*) AS rating_count FROM agent_ratings WHERE agent_id = $1',
    [agentId]
  );
  return result.rows[0];
}

async function alreadyRated(deliveryId) {
  const result = await pool.query('SELECT id FROM agent_ratings WHERE delivery_id = $1', [deliveryId]);
  return result.rows.length > 0;
}

module.exports = { createRating, findAverageForAgent, alreadyRated };
