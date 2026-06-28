require('./src/telemetry'); // must be required before anything else, per OTel convention

const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const dotenv = require('dotenv');
const client = require('prom-client');

dotenv.config();

const deliveryRoutes = require('./src/routes/deliveryRoutes');
const errorHandler = require('./src/middleware/errorHandler');
const { connectProducer } = require('./src/kafka/producer');
const { startConsumer } = require('./src/kafka/consumer');
const { initDB } = require('./src/config/db');

const app = express();
const PORT = process.env.PORT || 8005;

app.use(helmet());
app.use(cors());
app.use(express.json());

// Prometheus metrics
const register = new client.Registry();
client.collectDefaultMetrics({ register });
app.get('/metrics', async (req, res) => {
  res.set('Content-Type', register.contentType);
  res.end(await register.metrics());
});

app.get('/health', (req, res) => res.json({ status: 'ok', service: 'delivery-service' }));

app.use('/api/delivery', deliveryRoutes);

app.use(errorHandler);

async function start() {
  try {
    await initDB();
  } catch (err) {
    console.error('Database init failed:', err.message);
    process.exit(1); // unlike Kafka, the DB is not optional — fail fast
  }

  try {
    await connectProducer();
    await startConsumer();
  } catch (err) {
    // Kafka being down should never block the HTTP API from serving requests —
    // same non-fatal pattern used in order-service and payment-service.
    console.error('Kafka init failed, continuing without it:', err.message);
  }

  app.listen(PORT, () => {
    console.log(`✅ Delivery Service running on port ${PORT}`);
  });
}

start();

module.exports = app;
