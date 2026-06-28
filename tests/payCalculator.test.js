const { distanceKm, calculateBasePay, calculateSurgeBonus } = require('../src/services/payCalculator');

describe('payCalculator', () => {
  describe('distanceKm', () => {
    it('returns ~0 for identical coordinates', () => {
      expect(distanceKm(12.97, 77.59, 12.97, 77.59)).toBeCloseTo(0, 2);
    });

    it('returns a sensible distance for two known points ~5km apart', () => {
      // Roughly Koramangala to MG Road, Bengaluru
      const d = distanceKm(12.9352, 77.6146, 12.9758, 77.6045);
      expect(d).toBeGreaterThan(3);
      expect(d).toBeLessThan(8);
    });
  });

  describe('calculateBasePay', () => {
    it('returns the base fee for very short distances', () => {
      expect(calculateBasePay(0.5)).toBe(15);
    });

    it('scales linearly with distance beyond 1km', () => {
      // 1 base + (3-1)*6 = 15 + 12 = 27
      expect(calculateBasePay(3)).toBe(27);
    });

    it('caps at the maximum base pay for long distances', () => {
      expect(calculateBasePay(50)).toBe(90);
    });
  });

  describe('calculateSurgeBonus', () => {
    it('returns 0 when there is no surge', () => {
      expect(calculateSurgeBonus(30, 1)).toBe(0);
    });

    it('returns 40% of the surge premium', () => {
      // base=30, multiplier=2 -> extra = 30, bonus = 30*0.4 = 12
      expect(calculateSurgeBonus(30, 2)).toBe(12);
    });
  });
});
