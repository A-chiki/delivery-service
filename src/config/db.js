const { Pool } = require('pg');
require('dotenv').config();

const pool = new Pool({
  host: process.env.DB_HOST,
  port: process.env.DB_PORT,
  database: process.env.DB_NAME,
  user: process.env.DB_USER,
  password: process.env.DB_PASSWORD,
});

// Runs once on boot — creates tables if they don't exist yet.
// This mirrors the init pattern in payment-service/src/config/db.js
async function initDB() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS delivery_agents (
      id SERIAL PRIMARY KEY,
      user_id INTEGER NOT NULL,              -- references users.id in user-service's DB (no FK across services)
      vehicle_type VARCHAR(20) NOT NULL,      -- 'bike' | 'scooter' | 'bicycle'
      vehicle_number VARCHAR(20),
      license_number VARCHAR(50) NOT NULL,
      license_doc_url TEXT,
      id_doc_url TEXT,
      bank_account_no VARCHAR(30),
      ifsc_code VARCHAR(15),
      is_verified BOOLEAN DEFAULT FALSE,
      is_online BOOLEAN DEFAULT FALSE,
      is_busy BOOLEAN DEFAULT FALSE,        -- on an active delivery; separate from online/offline
      current_lat DOUBLE PRECISION,
      current_lng DOUBLE PRECISION,
      rating NUMERIC(3,2) DEFAULT 5.00,
      total_deliveries INTEGER DEFAULT 0,
      created_at TIMESTAMP DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS deliveries (
      id SERIAL PRIMARY KEY,
      order_id INTEGER NOT NULL,              -- references orders.id in order-service's DB
      agent_id INTEGER REFERENCES delivery_agents(id),
      restaurant_id VARCHAR(50),              -- Mongo ObjectId string from restaurant-service
      status VARCHAR(20) DEFAULT 'PENDING_ASSIGNMENT',
      -- PENDING_ASSIGNMENT -> ASSIGNED -> PICKED_UP -> DELIVERED  (or CANCELLED at any point before PICKED_UP)
      pickup_otp VARCHAR(6),
      delivery_otp VARCHAR(6),
      distance_km NUMERIC(6,2),
      base_pay NUMERIC(8,2),
      surge_bonus NUMERIC(8,2) DEFAULT 0,
      tip NUMERIC(8,2) DEFAULT 0,
      assigned_at TIMESTAMP,
      picked_up_at TIMESTAMP,
      delivered_at TIMESTAMP,
      created_at TIMESTAMP DEFAULT NOW()
    );
  `);

  await pool.query(`
    CREATE TABLE IF NOT EXISTS agent_ratings (
      id SERIAL PRIMARY KEY,
      delivery_id INTEGER REFERENCES deliveries(id),
      agent_id INTEGER REFERENCES delivery_agents(id),
      rating INTEGER CHECK (rating BETWEEN 1 AND 5),
      comment TEXT,
      created_at TIMESTAMP DEFAULT NOW()
    );
  `);

  console.log('✅ delivery-service tables ready');
}

module.exports = { pool, initDB };
