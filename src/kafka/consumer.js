const { Kafka } = require('kafkajs');
const deliveryModel = require('../models/deliveryModel');
const { distanceKm, calculateBasePay, calculateSurgeBonus } = require('../services/payCalculator');
const orderClient = require('../services/orderClient');

const kafka = new Kafka({
  clientId: process.env.KAFKA_CLIENT_ID || 'delivery-service',
  brokers: [process.env.KAFKA_BROKER || 'localhost:9092'],
});

const consumer = kafka.consumer({ groupId: process.env.KAFKA_GROUP_ID || 'delivery-service-group' });

// Topics produced by order-service. We only act on order.placed — everything
// else (status updates that originate elsewhere) is informational for now.
const TOPICS = ['order.placed', 'order.status.updated'];

async function handleOrderPlaced(payload) {
  // Expected shape, matching order-service's OrderEventProducer:
  // { orderId, restaurantId, userId, totalAmount, deliveryLat, deliveryLng, type: 'order_placed' }
  const existing = await deliveryModel.findByOrderId(payload.orderId);
  if (existing) return; // idempotency guard — Kafka can redeliver

  let surgeMultiplier = 1;
  let distance = 3; // sane fallback if restaurant lookup fails entirely

  try {
    surgeMultiplier = await orderClient.getRestaurantSurge(payload.restaurantId);
    const restaurantLoc = await orderClient.getRestaurantLocation(payload.restaurantId);
    if (restaurantLoc?.lat && payload.deliveryLat) {
      distance = distanceKm(restaurantLoc.lat, restaurantLoc.lng, payload.deliveryLat, payload.deliveryLng);
    }
  } catch (err) {
    console.warn('Falling back to default distance/surge for order', payload.orderId, err.message);
  }

  const basePay = calculateBasePay(distance);
  const surgeBonus = calculateSurgeBonus(basePay, surgeMultiplier);

  await deliveryModel.createDelivery({
    orderId: payload.orderId,
    restaurantId: payload.restaurantId,
    distanceKm: distance,
    basePay,
    surgeBonus,
  });

  console.log(`📦 Delivery record created for order ${payload.orderId} (₹${basePay} + ₹${surgeBonus} surge)`);
}

async function startConsumer() {
  await consumer.connect();
  await consumer.subscribe({ topics: TOPICS, fromBeginning: false });

  await consumer.run({
    eachMessage: async ({ topic, message }) => {
      try {
        const payload = JSON.parse(message.value.toString());

        if (topic === 'order.placed') {
          await handleOrderPlaced(payload);
        }
        // order.status.updated is logged only for now — no action needed yet,
        // since delivery-service drives status changes itself in the other direction.
      } catch (err) {
        // Never let one bad message crash the consumer loop.
        console.error(`Error processing message on ${topic}:`, err.message);
      }
    },
  });

  console.log('✅ Kafka consumer running (delivery-service)');
}

module.exports = { startConsumer };
