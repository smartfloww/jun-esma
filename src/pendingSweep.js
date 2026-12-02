// Pending sweep: a simple timer loop that runs about every minute.
// It finds pending bookings older than pendingHoldMinutes (10) and for
// each one asks HitPay ONE time for the real status:
//   - actually succeeded  -> mark the booking "paid" and record payment
//   - anything else      -> mark the booking "failed" forever, slot freed
// Each booking is processed only once: the status update to paid or
// failed happens before any retry could ever run again, and the sweep
// only ever looks at bookings whose status is still "pending".

const supabase = require('./supabase');
const hitpay = require('./hitpay');
const config = require('./config');

function minutesAgoIso(minutes) {
  return new Date(Date.now() - minutes * 60 * 1000).toISOString();
}

// Mark one booking paid and record the payment. Safe to run twice:
// the payment insert is skipped when a payment row already exists.
async function markPaid(booking) {
  const { data: existing } = await supabase
    .from('payments')
    .select('id')
    .eq('booking_id', booking.id)
    .maybeSingle();
  if (!existing) {
    await supabase.from('payments').insert({
      booking_id: booking.id,
      amount: config.depositAmount + config.platformFee,
      currency: config.currency,
      hitpay_payment_request_id: booking.hitpay_payment_request_id,
      status: 'paid',
      paid_at: new Date().toISOString()
    });
  }
  await supabase
    .from('bookings')
    .update({ status: 'paid', updated_at: new Date().toISOString() })
    .eq('id', booking.id)
    .eq('status', 'pending'); // only once
}

// Mark one booking failed forever. Failed frees the slot because
// failed bookings never count toward capacity.
async function markFailed(booking) {
  await supabase
    .from('bookings')
    .update({ status: 'failed', updated_at: new Date().toISOString() })
    .eq('id', booking.id)
    .eq('status', 'pending'); // only once
}

async function sweepOnce() {
  const cutoff = minutesAgoIso(config.pendingHoldMinutes);
  const { data: stale, error } = await supabase
    .from('bookings')
    .select('id, hitpay_payment_request_id')
    .eq('status', 'pending')
    .lt('created_at', cutoff);
  if (error) throw error;

  for (const booking of stale || []) {
    try {
      if (!booking.hitpay_payment_request_id) {
        // No payment request was ever created: fail it, free the slot.
        await markFailed(booking);
        continue;
      }
      // ONE status check, then a final decision, never again.
      const payment = await hitpay.getPaymentRequestStatus(booking.hitpay_payment_request_id);
      if (payment && payment.status === 'completed') {
        await markPaid(booking);
      } else {
        await markFailed(booking);
      }
    } catch (err) {
      // The HitPay check itself failed (network and so on). Leave this
      // booking pending for now; the next sweep run retries it because
      // its status is still "pending". The hold has already expired, so
      // it no longer blocks anyone.
      console.error(`Sweep: could not check booking ${booking.id}: ${err.message}`);
    }
  }
}

// Run about every minute. Errors in one run never stop the loop.
function startSweep() {
  const tick = async () => {
    try {
      await sweepOnce();
    } catch (err) {
      console.error('Sweep run failed:', err.message);
    }
  };
  tick();
  return setInterval(tick, 60 * 1000);
}

module.exports = { startSweep, sweepOnce, markPaid, markFailed };
