const { Kafka } = require('kafkajs');
require('dotenv').config();

const kafka = new Kafka({
  clientId: process.env.KAFKA_CLIENT_ID || 'delivery-service',
  brokers: [process.env.KAFKA_BROKER || 'localhost:9092'],
});

const producer = kafka.producer();
let isConnected = false;

async function connectProducer() {
  await producer.connect();
  isConnected = true;
  console.log('✅ Kafka producer connected (delivery-service)');
}

// Every publish call is wrapped so a Kafka outage never blocks the
// HTTP response that triggered it — identical philosophy to
// order-service's OrderEventProducer and payment-service's producer.js
async function publishEvent(topic, payload) {
  if (!isConnected) {
    console.warn(`Kafka not connected — skipping publish to ${topic}`);
    return;
  }
  try {
    await producer.send({
      topic,
      messages: [{ value: JSON.stringify(payload) }],
    });
  } catch (err) {
    console.error(`Failed to publish to ${topic}:`, err.message);
  }
}

module.exports = { connectProducer, publishEvent };
