// Booking rules that depend on the service list: the server always
// recalculates prices, durations and totals from src/config.js and
// NEVER trusts totals sent from the browser.

const crypto = require('crypto');
const config = require('./config');

// The browser sends [{ name, count }, ...]. The server looks up every
// service by name and computes every total itself. The total duration
// must fit within opening hours and, when a start time is given, end by
// closing time.
function buildCart(items, startTime) {
  if (!Array.isArray(items) || items.length === 0) {
    return { ok: false, reason: 'no services selected' };
  }
  const lines = [];
  const seen = new Set();
  for (const item of items) {
    const name = String((item && item.name) || '').trim();
    const count = Number((item && item.count) || 0);
    if (!Number.isInteger(count) || count < 1) {
      return { ok: false, reason: 'invalid count' };
    }
    const service = config.services.find((s) => s.name === name);
    if (!service) {
      return { ok: false, reason: `unknown service: ${name}` };
    }
    if (seen.has(name)) {
      // Merge duplicate lines instead of trusting the browser's shape.
      lines.find((l) => l.name === name).count += count;
      continue;
    }
    seen.add(name);
    lines.push({
      name: service.name,
      count,
      price: service.price,
      minutes: service.minutes
    });
  }
  let totalPrice = 0;
  let totalMinutes = 0;
  let totalCount = 0;
  for (const line of lines) {
    totalPrice += line.price * line.count;
    totalMinutes += line.minutes * line.count;
    totalCount += line.count;
  }

  if (totalMinutes > config.closeMinutes - config.openMinutes) {
    return { ok: false, reason: 'services exceed the salon opening hours' };
  }

  if (startTime !== undefined && startTime !== null) {
    const match = /^(\d{2}):(\d{2})$/.exec(String(startTime));
    if (!match) return { ok: false, reason: 'invalid start time' };
    const startMinutes = Number(match[1]) * 60 + Number(match[2]);
    if (
      startMinutes < config.openMinutes ||
      startMinutes > config.closeMinutes ||
      startMinutes + totalMinutes > config.closeMinutes
    ) {
      return { ok: false, reason: 'services exceed the salon opening hours' };
    }
  }

  return {
    ok: true,
    lines,
    services: lines.map((l) => ({ name: l.name, count: l.count, price: l.price, minutes: l.minutes })),
    totalCount,
    totalMinutes,
    totalPrice,
    depositAmount: config.depositAmount,
    platformFee: config.platformFee,
    payNowAmount: config.depositAmount + config.platformFee
  };
}

// A booking id is a short random reference the customer and HitPay can carry.
function newBookingId() {
  return 'BK-' + crypto.randomBytes(4).toString('hex').toUpperCase();
}

module.exports = { buildCart, newBookingId };
