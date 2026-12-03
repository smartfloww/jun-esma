// Booking confirmation page. HitPay sends the customer back here after
// payment. The page shows the CURRENT status from the server: paid,
// pending or failed. The redirect alone is never trusted as proof of
// payment; the webhook (or the one-time sweep check) is what confirms.
(function () {
  'use strict';

  var params = new URLSearchParams(window.location.search);
  var bookingId = params.get('id');

  var statusEl = document.getElementById('confirm-status');
  var noteEl = document.getElementById('confirm-note');

  function render(status) {
    statusEl.className = 'confirm-status';
    if (status === 'paid') {
      statusEl.classList.add('is-paid');
      statusEl.textContent = 'Paid — booking confirmed.';
      noteEl.textContent = 'Thank you! Your appointment is confirmed. We look forward to seeing you at the salon.';
    } else if (status === 'completed') {
      statusEl.classList.add('is-paid');
      statusEl.textContent = 'Paid — booking confirmed.';
      noteEl.textContent = 'Thank you! Your appointment is confirmed.';
    } else if (status === 'pending') {
      statusEl.classList.add('is-pending');
      statusEl.textContent = 'Confirming your payment…';
      noteEl.textContent = 'We are verifying your payment with HitPay. This can take a few moments; this page updates automatically.';
    } else if (status === 'failed') {
      statusEl.classList.add('is-failed');
      statusEl.textContent = 'Payment not completed.';
      noteEl.textContent = 'The payment did not go through, so the slot was released. You can book again any time.';
    } else if (status === 'cancelled') {
      statusEl.classList.add('is-failed');
      statusEl.textContent = 'Booking cancelled.';
      noteEl.textContent = 'This booking was cancelled. Book again any time you like.';
    } else {
      statusEl.textContent = 'Booking not found.';
      noteEl.textContent = 'We could not find this booking. If you just paid, nothing is lost; contact the salon.';
    }
  }

  function load() {
    if (!bookingId) { render('unknown'); return; }
    fetch('/api/bookings/' + encodeURIComponent(bookingId) + '/status')
      .then(function (res) { return res.json(); })
      .then(function (data) { render(data.status || 'unknown'); })
      .catch(function () { render('unknown'); });
  }

  // While pending, re-check a few times: webhooks can land moments
  // after the customer returns.
  var tries = 0;
  function tick() {
    load();
    tries += 1;
    if (tries < 10) setTimeout(tick, 6000);
  }
  tick();
})();
