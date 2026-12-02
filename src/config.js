// ---------------------------------------------------------------------------
// ONE CONFIG PLACE
// ---------------------------------------------------------------------------
// Every number the owner may want to change lives in this file:
// deposit, platform fee, limits, open hours, closed day, pending hold time
// and the final service list (prices and durations are FINAL - copy exactly).
// No other file hardcodes any of these numbers.
// ---------------------------------------------------------------------------

module.exports = {
  // Money (PHP). Deposit + platform fee = what the customer pays online.
  depositAmount: 100,
  platformFee: 10,
  currency: 'PHP',

  // Booking limits.
  maxServicesPerBooking: 4,   // maximum distinct services in one booking
  maxParallelAppointments: 7, // maximum overlapping appointments in a block
  maxAppointmentsPerDay: 20,   // maximum appointments for one calendar day

  // Daily schedule. Start times run from openMinutes to closeMinutes
  // in steps of stepMinutes. Every appointment must end by closeMinutes.
  openMinutes: 9 * 60,    // 9:00
  closeMinutes: 19 * 60,  // 19:00
  stepMinutes: 30,        // a start time every 30 minutes
  closedWeekday: 1,       // 0 = Sunday ... 6 = Saturday. 1 = Monday (closed).

  // Pending hold. A pending booking holds its slot for this many minutes.
  pendingHoldMinutes: 10,

  // Timezone. All times are Philippines time (UTC+8). The server stores
  // dates as plain 'YYYY-MM-DD' strings and times as 'HH:MM' so no
  // timezone conversion is ever needed anywhere.
  timezone: 'Asia/Manila',

  // The final service list. Prices in PHP, durations in minutes.
  // Bridal Make Over and Groom Make Over are NOT here on purpose:
  // they are inquiry-only services and never appear in booking.
  services: [
    { name: 'Hair Cut', price: 300, minutes: 45, category: 'Hair Services' },
    { name: 'Blow Dry', price: 300, minutes: 30, category: 'Hair Services' },
    { name: 'Hair Iron', price: 450, minutes: 60, category: 'Hair Services' },
    { name: 'Balayage', price: 1499, minutes: 180, category: 'Hair Services' },
    { name: 'Hair Colour Retouch', price: 999, minutes: 120, category: 'Hair Services' },
    { name: 'Hair Colour IGORA', price: 2000, minutes: 180, category: 'Hair Services' },
    { name: 'Tri-Colour/Highlight', price: 3000, minutes: 180, category: 'Hair Services' },
    { name: 'Hair Rebonding Promo', price: 1499, minutes: 270, category: 'Hair Services' },
    { name: 'Hair Rebonding Glatt', price: 3500, minutes: 270, category: 'Hair Services' },
    { name: 'Brazilian Keratin', price: 2500, minutes: 120, category: 'Hair Services' },
    { name: 'Brazilian Botox', price: 699, minutes: 120, category: 'Hair Services' },
    { name: 'Manicure', price: 200, minutes: 30, category: 'Nail Services' },
    { name: 'Pedicure', price: 250, minutes: 30, category: 'Nail Services' },
    { name: 'Foot SPA with Pedi', price: 450, minutes: 60, category: 'Nail Services' },
    { name: 'Hair & Make Up', price: 2500, minutes: 120, category: 'Makeup Services' },
    { name: 'Eyebrow', price: 10000, minutes: 180, category: 'Semi-Permanent Makeup Services' },
    { name: 'Eyeliner', price: 6000, minutes: 180, category: 'Semi-Permanent Makeup Services' },
    { name: 'Liptinting', price: 8000, minutes: 180, category: 'Semi-Permanent Makeup Services' },
    { name: 'Blusher', price: 10000, minutes: 180, category: 'Semi-Permanent Makeup Services' },
    { name: 'Underarm Waxing', price: 250, minutes: 60, category: 'Waxing Services' },
    { name: 'Brazilian Bikini Waxing', price: 750, minutes: 60, category: 'Waxing Services' },
    { name: 'Brazilian for Men', price: 750, minutes: 60, category: 'Waxing Services' },
    { name: 'Massage', price: 500, minutes: 60, category: 'Other Services' },
    { name: 'Facial', price: 1000, minutes: 60, category: 'Other Services' }
  ]
};
