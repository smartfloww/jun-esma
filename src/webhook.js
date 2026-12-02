// HitPay webhook receiver.
// Route: POST /hitpay-webhook
// The signature header "Hitpay-Signature" is HMAC-SHA256 of the RAW
// request body bytes keyed with the webhook salt from the environment.
// It is verified with a constant-time comparison BEFORE anything is
// trusted. Wrong signature -> 401 and nothing happens.
//
// Events handled (the only two the owner subscribes to):
//   payment_request.completed -> mark the booking "paid", record payment
//   payment_request.failed    -> mark the booking "failed" (frees the slot)
//
// The event type is read from the payload: a completed payment request
// webhook carries status "succeeded", a failed one carries status
// "failed". Webhooks can arrive more than once: applying the same
// status twice is harmless and no duplicate payment row is ever created.

const express = require('express');
const supabase = require('./supabase');
const hitpay = require('./hitpay');
const { markPaid, markFailed } = require('./pendingSweep');

const router = express.Router();

// Capture the raw body bytes BEFORE parsing, because the signature is
// computed over exactly the bytes HitPay sent. This router is mounted
// at /hitpay-webhook in server.js, so the path inside is '/'.
router.post('/', (req, res, next) => {
  const chunks = [];
  req.on('data', (chunk) => chunks.push(chunk));
  req.on('end', () => {
    req.rawBody = Buffer.concat(chunks);
    try {
      req.body = req.rawBody.length ? JSON.parse(req.rawBody.toString('utf8')) : {};
    } catch {
      req.body = {};
    }
    next();
  });
  req.on('error', () => res.status(400).send('read error'));
}, (req, res) => {
  const rawBody = req.rawBody ? req.rawBody.toString('utf8') : '';
  const signature = req.get('Hitpay-Signature');
  if (!hitpay.verifySignature(rawBody, signature)) {
    return res.status(401).send('invalid signature');
  }

  const event = req.body || {};
  const status = String(event.status || '').toLowerCase();

  // Find the booking by its HitPay payment request id, or by the
  // reference number (which is the booking id) as a fallback.
  const paymentRequestId = event.payment_request_id || event.id;
  const reference = event.reference_number || null;

  (async () => {
    let booking = null;
    if (paymentRequestId) {
      const { data } = await supabase
        .from('bookings')
        .select('id, status, hitpay_payment_request_id')
        .eq('status', 'pending')
        .eq('hitpay_payment_request_id', paymentRequestId)
        .maybeSingle();
      booking = data;
    }
    if (!booking && reference) {
      const { data } = await supabase
        .from('bookings')
        .select('id, status, hitpay_payment_request_id')
        .eq('status', 'pending')
        .eq('id', reference)
        .maybeSingle();
      booking = data;
    }
    if (!booking) {
      // Unknown or already-processed booking: acknowledge so HitPay
      // does not retry forever.
      return res.status(200).send('booking not found');
    }

    if (status === 'succeeded' || status === 'completed') {
      await markPaid(booking);
      return res.status(200).send('ok');
    }
    if (status === 'failed') {
      await markFailed(booking);
      return res.status(200).send('ok');
    }
    // Any other status (pending and so on): nothing to do yet.
    res.status(200).send('ignored');
  })().catch((err) => {
    console.error('webhook error:', err.message);
    res.status(500).send('error');
  });
});

module.exports = router;
