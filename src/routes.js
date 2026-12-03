// Booking routes (the customer-facing API). The server is the judge:
// every price, total, capacity and rule is recalculated here on every
// request. The browser's arithmetic is never trusted.

const express = require('express');
const supabase = require('./supabase');
const config = require('./config');
const availability = require('./availability');
const { buildCart, newBookingId } = require('./booking');
const hitpay = require('./hitpay');

const router = express.Router();

router.get('/api/blocked-dates', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('blocked_dates')
      .select('blocked_date')
      .order('blocked_date', { ascending: true });
    if (error) throw error;
    res.json({ blockedDates: (data || []).map((row) => row.blocked_date) });
  } catch (err) {
    console.error('public blocked dates error:', err.message);
    res.status(500).json({ error: 'Could not load unavailable dates.' });
  }
});

// The service list for the Book Now page: names, prices and durations
// come straight from the single config, so the browser can never show
// a price the server does not agree with.
router.get('/api/services', (req, res) => {
  res.json({
    services: config.services.map((s) => ({
      name: s.name,
      price: s.price,
      minutes: s.minutes,
      category: s.category
    }))
  });
});

// Small helper: the current Manila date/time, one place.
function now() {
  return availability.nowInManila();
}

// Validate name / email / mobile the simple way.
function validDetails(name, email, mobile) {
  const n = String(name || '').trim();
  const e = String(email || '').trim();
  const m = String(mobile || '').trim();
  if (n.length < 1 || n.length > 100) return false;
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(e)) return false;
  if (m.length < 7 || m.length > 20) return false;
  return true;
}

// Step 2 support: which start times are possible for this cart on this
// date? Returns { date, times: ['HH:MM', ...] }.
router.post('/api/availability', async (req, res) => {
  try {
    const { date, services } = req.body || {};
    if (!availability.isValidDateKey(date)) {
      return res.status(400).json({ error: 'invalid date' });
    }
    const cart = buildCart(services);
    if (!cart.ok) return res.status(400).json({ error: cart.reason });

    const result = await availability.freeStartTimes(supabase, date, cart.totalMinutes, now());
    if (!result.ok) {
      if (result.reason === 'blocked') {
        return res.status(409).json({
          error: 'This date is no longer available. Please choose another date.',
          reason: 'blocked'
        });
      }
      return res.status(400).json({ error: result.reason });
    }

    res.json({
      date,
      times: result.times.map(availability.formatTime)
    });
  } catch (err) {
    console.error('availability error:', err.message);
    res.status(500).json({ error: 'Could not check availability. Please try again.' });
  }
});

// Pay moment. The server re-checks EVERY rule at this exact moment
// (including pending bookings inside their hold), creates the booking
// with status "pending", creates the HitPay payment request and sends
// the customer to the HitPay checkout page.
router.post('/api/bookings', async (req, res) => {
  try {
    const { services, date, time, name, email, mobile } = req.body || {};

    const cart = buildCart(services, time);
    if (!cart.ok) return res.status(400).json({ error: cart.reason });

    if (!availability.isValidDateKey(date)) {
      return res.status(400).json({ error: 'invalid date' });
    }

    const check = await availability.canBook(supabase, date, time, cart.totalMinutes, now());
    if (!check.ok) {
      if (check.reason === 'blocked') {
        return res.status(409).json({
          error: 'This date is no longer available. Please choose another date.',
          reason: 'blocked'
        });
      }
      if (check.reason === 'taken') {
        // Friendly message, exactly as required. The front end also
        // shows a back button; this JSON carries the reason code.
        return res.status(409).json({
          error: 'Sorry, this time was just booked. Please try another time.',
          reason: 'taken'
        });
      }
      return res.status(400).json({ error: 'That date or time is not available.' });
    }

    if (!validDetails(name, email, mobile)) {
      return res.status(400).json({ error: 'Please fill in your name, a valid email and your mobile number.' });
    }

    const booking = {
      id: newBookingId(),
      name: String(name).trim(),
      email: String(email).trim(),
      mobile: String(mobile).trim(),
      services: cart.services,
      appointment_date: date,
      start_time: String(time),
      duration_minutes: cart.totalMinutes,
      total_price: cart.totalPrice,
      deposit_amount: config.depositAmount,
      platform_fee: config.platformFee,
      status: 'pending'
    };

    const { error: insertError } = await supabase.from('bookings').insert(booking);
    if (insertError) throw insertError;

    let payment;
    try {
      payment = await hitpay.createPaymentRequest(booking);
    } catch (payError) {
      // Payment creation failed: release the held slot so nothing gets
      // stuck, and show the friendly message.
      await supabase
        .from('bookings')
        .update({ status: 'failed', updated_at: new Date().toISOString() })
        .eq('id', booking.id)
        .eq('status', 'pending');
      console.error('HitPay payment creation failed:', payError.message);
      return res.status(502).json({
        error: 'Something went wrong starting your payment. Please try again.',
        reason: 'payment_failed'
      });
    }

    // Remember the HitPay id on the booking so the webhook and the
    // sweep can find it.
    await supabase
      .from('bookings')
      .update({
        hitpay_payment_request_id: payment.id,
        updated_at: new Date().toISOString()
      })
      .eq('id', booking.id);

    res.json({ bookingId: booking.id, checkoutUrl: payment.url });
  } catch (err) {
    console.error('booking error:', err.message);
    res.status(500).json({ error: 'Could not create your booking. Please try again.' });
  }
});

// Confirmation page support: the current status of one booking, by id
// only, with no personal details exposed.
router.get('/api/bookings/:id/status', async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('bookings')
      .select('id, status')
      .eq('id', req.params.id)
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'not found' });
    res.json({ id: data.id, status: data.status });
  } catch (err) {
    console.error('status error:', err.message);
    res.status(500).json({ error: 'Could not load the booking status.' });
  }
});

module.exports = router;
