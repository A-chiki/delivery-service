// Pay calculation — mirrors the real-world model described by Swiggy/Zepto's
// own rider-facing materials: a base fee that scales with distance, plus a
// surge bonus pulled from restaurant-service's existing surge multiplier
// rather than computing a second, independent surge system.

const BASE_FEE = 15;        // minimum payout per delivery, in rupees
const PER_KM_RATE = 6;      // additional rupees per km beyond the first km
const MAX_BASE_PAY = 90;    // cap, matching the real-world range I found (₹15–90)

/**
 * Haversine distance between two lat/lng points, in kilometers.
 */
function distanceKm(lat1, lng1, lat2, lng2) {
  const R = 6371; // Earth's radius in km
  const dLat = ((lat2 - lat1) * Math.PI) / 180;
  const dLng = ((lng2 - lng1) * Math.PI) / 180;
  const a =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((lat1 * Math.PI) / 180) *
      Math.cos((lat2 * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return R * c;
}

/**
 * Base pay before any surge multiplier is applied.
 */
function calculateBasePay(distance) {
  const pay = BASE_FEE + Math.max(0, distance - 1) * PER_KM_RATE;
  return Math.min(Math.round(pay * 100) / 100, MAX_BASE_PAY);
}

/**
 * Surge bonus = a slice of the restaurant's current surge multiplier,
 * passed in from restaurant-service rather than recomputed here. Riders get
 * a flat 40% of whatever extra the customer is being charged for surge —
 * keeps Delivery Service from needing its own weather/festival/peak-hour logic.
 */
function calculateSurgeBonus(basePay, surgeMultiplier = 1) {
  if (surgeMultiplier <= 1) return 0;
  const extra = basePay * (surgeMultiplier - 1);
  return Math.round(extra * 0.4 * 100) / 100;
}

module.exports = { distanceKm, calculateBasePay, calculateSurgeBonus };
