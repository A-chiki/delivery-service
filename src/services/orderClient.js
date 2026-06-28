const axios = require('axios');

const ORDER_SERVICE_URL = process.env.ORDER_SERVICE_URL || 'http://localhost:8002';
const RESTAURANT_SERVICE_URL = process.env.RESTAURANT_SERVICE_URL || 'http://localhost:8001';

// Short timeouts on purpose — if either service is slow, we'd rather fail
// fast and let the caller decide what to do than hang the whole request.
const client = axios.create({ timeout: 5000 });

/**
 * Pulls the order's status so Delivery Service never has to duplicate
 * order-service's state machine — it just asks before acting.
 */
async function getOrder(orderId, authHeader) {
  const res = await client.get(`${ORDER_SERVICE_URL}/api/orders/${orderId}`, {
    headers: { Authorization: authHeader },
  });
  return res.data?.data || res.data;
}

/**
 * Tells order-service the order is now OUT_FOR_DELIVERY / DELIVERED, so the
 * customer-facing order status stays in sync with what delivery-service knows.
 */
async function updateOrderStatus(orderId, status, authHeader) {
  await client.put(
    `${ORDER_SERVICE_URL}/api/orders/${orderId}/status`,
    { status },
    { headers: { Authorization: authHeader } }
  );
}

/**
 * Reuses restaurant-service's existing surge multiplier rather than
 * computing a second, independent surge system in this service.
 */
async function getRestaurantSurge(restaurantId) {
  try {
    const res = await client.get(`${RESTAURANT_SERVICE_URL}/api/restaurants/${restaurantId}`);
    return res.data?.data?.surge_multiplier || 1;
  } catch (err) {
    console.warn('Could not fetch surge multiplier, defaulting to 1:', err.message);
    return 1; // never block delivery creation just because surge lookup failed
  }
}

async function getRestaurantLocation(restaurantId) {
  const res = await client.get(`${RESTAURANT_SERVICE_URL}/api/restaurants/${restaurantId}`);
  const r = res.data?.data || res.data;
  return { lat: r.lat, lng: r.lng };
}

module.exports = { getOrder, updateOrderStatus, getRestaurantSurge, getRestaurantLocation };
