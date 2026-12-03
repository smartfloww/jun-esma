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

  var pollingStartedAt = Date.now();
  var pollingTimer;

  function load() {
    if (!bookingId) {
      render('unknown');
      return;
    }

    fetch('/api/bookings/' + encodeURIComponent(bookingId) + '/status')
      .then(function (res) { return res.json(); })
      .then(function (data) {
        var status = data.status || 'unknown';
        render(status);

        if (status !== 'pending') return;

        var elapsed = Date.now() - pollingStartedAt;
        if (elapsed >= 70000) return;

        var interval = elapsed < 10000 ? 2000 : 5000;
        var delay = Math.min(interval, 70000 - elapsed);
        pollingTimer = setTimeout(load, delay);
      })
      .catch(function () {
        clearTimeout(pollingTimer);
        render('unknown');
      });
  }

  load();
})();
