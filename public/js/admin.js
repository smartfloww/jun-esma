// Admin page. Login uses Supabase Auth (email + password, no signup
// anywhere). All booking and revenue data is fetched from THIS server's
// admin API with the session access token; the server verifies the
// token again before returning anything.
(function () {
  'use strict';

  var $ = function (sel) { return document.querySelector(sel); };

  var supabaseClient = null;
  var currentStatus = 'paid';
  var currentBookingPeriod = 'day';
  var currentScope = 'day';
  var bookingRequest = 0;
  var revenueRequest = 0;
  var blockedDatesRequest = 0;
  var bookingActionsInFlight = new Set();
  var blockedDateActionsInFlight = new Set();

  function money(value) {
    return '₱' + Number(value || 0).toLocaleString('en-PH');
  }

  function pad2(n) { return String(n).padStart(2, '0'); }
  function dateKey(date) {
    return date.getUTCFullYear() + '-' + pad2(date.getUTCMonth() + 1) + '-' + pad2(date.getUTCDate());
  }

  function todayKey() {
    var parts = new Intl.DateTimeFormat('en', {
      timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit'
    }).formatToParts(new Date()).reduce(function (result, part) {
      if (part.type !== 'literal') result[part.type] = part.value;
      return result;
    }, {});
    return parts.year + '-' + parts.month + '-' + parts.day;
  }

  function bookingRange() {
    var today = todayKey();
    var parts = today.split('-').map(Number);
    var anchor = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    var start = anchor;
    var end;
    if (currentBookingPeriod === 'week') {
      start = new Date(anchor.getTime() - ((anchor.getUTCDay() + 6) % 7) * 86400000);
      end = new Date(start.getTime() + 7 * 86400000);
    } else if (currentBookingPeriod === 'month') {
      start = new Date(Date.UTC(parts[0], parts[1] - 1, 1));
      end = new Date(Date.UTC(parts[0], parts[1], 1));
    } else {
      end = new Date(anchor.getTime() + 86400000);
    }
    return { start: dateKey(start), end: dateKey(end) };
  }

  function bookingPeriodLabel() {
    if (currentBookingPeriod === 'week') return 'this week';
    if (currentBookingPeriod === 'month') return 'this month';
    return 'today';
  }

  function bookingHeading() {
    if (currentBookingPeriod === 'week') return "This week's bookings";
    if (currentBookingPeriod === 'month') return "This month's bookings";
    return "Today's bookings";
  }

  // ---- Setup ---------------------------------------------------------------

  function createClient() {
    // The public config endpoint hands the browser only the anon key
    // and the project URL: with RLS enabled that key can do nothing
    // but the admin login. The service key NEVER appears here.
    return fetch('/api/public-config')
      .then(function (res) { return res.json(); })
      .then(function (cfg) {
        return window.supabase.createClient(cfg.supabaseUrl, cfg.anonKey, {
          auth: { persistSession: true }
        });
      });
  }

  // ---- Session ---------------------------------------------------------------

  function showApp(email) {
    $('#login-view').hidden = true;
    $('#app-view').hidden = false;
    $('#admin-greeting').textContent = 'Logged in as ' + email + '. Manage appointments and review revenue.';
    showRoute(window.location.pathname, false);
  }

  function showRoute(path, pushState) {
    var route = path === '/admin/revenue'
      ? 'revenue'
      : path === '/admin/blocked-dates' ? 'blocked-dates' : 'bookings';
    var target = '/admin/' + route;
    if (pushState && window.location.pathname !== target) {
      window.history.pushState({}, '', target);
    }
    $('#view-bookings').hidden = route !== 'bookings';
    $('#view-revenue').hidden = route !== 'revenue';
    $('#view-blocked-dates').hidden = route !== 'blocked-dates';
    $('#admin-page-title').textContent = route === 'bookings'
      ? 'Bookings'
      : route === 'revenue' ? 'Revenue' : 'Blocked Dates';
    document.querySelectorAll('#tab-bookings, #mobile-tab-bookings').forEach(function (link) {
      link.classList.toggle('is-active', route === 'bookings');
      if (route === 'bookings') link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    document.querySelectorAll('#tab-revenue, #mobile-tab-revenue').forEach(function (link) {
      link.classList.toggle('is-active', route === 'revenue');
      if (route === 'revenue') link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    document.querySelectorAll('#tab-blocked-dates, #mobile-tab-blocked-dates').forEach(function (link) {
      link.classList.toggle('is-active', route === 'blocked-dates');
      if (route === 'blocked-dates') link.setAttribute('aria-current', 'page');
      else link.removeAttribute('aria-current');
    });
    if (route === 'bookings') loadBookings();
    else if (route === 'revenue') loadRevenue();
    else loadBlockedDates();
  }

  function showLogin() {
    $('#login-view').hidden = false;
    $('#app-view').hidden = true;
  }

  function getSession() {
    return supabaseClient.auth.getSession().then(function (result) {
      return result.data.session;
    });
  }

  function authHeaders(session) {
    return session
      ? { Authorization: 'Bearer ' + session.access_token }
      : {};
  }

  // ---- TAB 3: blocked dates -------------------------------------------------

  function setBlockedDatesMessage(text, success) {
    var msg = $('#blocked-dates-msg');
    msg.textContent = text;
    msg.classList.toggle('is-success', Boolean(success));
  }

  function formatBlockedDate(date) {
    return new Intl.DateTimeFormat('en-PH', {
      weekday: 'long',
      year: 'numeric',
      month: 'long',
      day: 'numeric',
      timeZone: 'Asia/Manila'
    }).format(new Date(date + 'T12:00:00+08:00'));
  }

  function confirmAdminAction(title, message, confirmLabel) {
    var dialog = $('#admin-confirm-dialog');
    var titleElement = $('#admin-confirm-title');
    var messageElement = $('#admin-confirm-message');
    var confirmButton = $('#admin-confirm-submit');
    var cancelButton = $('#admin-confirm-cancel');

    titleElement.textContent = title;
    messageElement.textContent = message;
    confirmButton.textContent = confirmLabel;

    return new Promise(function (resolve) {
      function finish(confirmed) {
        dialog.removeEventListener('cancel', onCancel);
        confirmButton.removeEventListener('click', onConfirm);
        cancelButton.removeEventListener('click', onDismiss);
        dialog.close();
        resolve(confirmed);
      }
      function onCancel(event) {
        event.preventDefault();
        finish(false);
      }
      function onConfirm() { finish(true); }
      function onDismiss() { finish(false); }

      dialog.addEventListener('cancel', onCancel);
      confirmButton.addEventListener('click', onConfirm);
      cancelButton.addEventListener('click', onDismiss);
      dialog.showModal();
      cancelButton.focus();
    });
  }

  function loadBlockedDates(successMessage) {
    var request = ++blockedDatesRequest;
    var list = $('#blocked-dates-list');
    list.setAttribute('aria-busy', 'true');
    list.innerHTML = '';
    setBlockedDatesMessage('Loading blocked dates…', false);
    getSession().then(function (session) {
      if (!session) return showLogin();
      return fetch('/api/admin/blocked-dates', { headers: authHeaders(session) })
        .then(function (res) {
          return res.json().then(function (data) {
            if (!res.ok) throw new Error(data.error || 'Could not load blocked dates.');
            return data;
          });
        })
        .then(function (data) {
          if (request !== blockedDatesRequest) return;
          renderBlockedDates(data.blockedDates || []);
          list.setAttribute('aria-busy', 'false');
          setBlockedDatesMessage(successMessage || '', Boolean(successMessage));
        });
    }).catch(function (error) {
      if (request !== blockedDatesRequest) return;
      list.setAttribute('aria-busy', 'false');
      list.innerHTML = '';
      setBlockedDatesMessage(error.message || 'Could not load blocked dates.', false);
    });
  }

  function renderBlockedDates(blockedDates) {
    var list = $('#blocked-dates-list');
    list.innerHTML = '';
    if (blockedDates.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'admin-empty';
      empty.textContent = 'No dates are currently blocked.';
      list.appendChild(empty);
      return;
    }

    blockedDates.forEach(function (blockedDate) {
      var card = document.createElement('article');
      card.className = 'admin-card blocked-date-card';
      var details = document.createElement('div');
      details.className = 'blocked-date-details';
      var date = document.createElement('strong');
      date.textContent = formatBlockedDate(blockedDate.blocked_date);
      details.appendChild(date);
      if (blockedDate.reason) {
        var reason = document.createElement('p');
        reason.textContent = blockedDate.reason;
        details.appendChild(reason);
      }
      var remove = document.createElement('button');
      remove.type = 'button';
      remove.className = 'admin-btn is-quiet';
      remove.textContent = 'Remove';
      remove.disabled = blockedDateActionsInFlight.has(blockedDate.blocked_date);
      remove.addEventListener('click', function () {
        removeBlockedDate(blockedDate.blocked_date);
      });
      card.appendChild(details);
      card.appendChild(remove);
      list.appendChild(card);
    });
  }

  function removeBlockedDate(date) {
    if (blockedDateActionsInFlight.has(date)) return;
    confirmAdminAction(
      'Remove blocked date?',
      'Remove the block for ' + formatBlockedDate(date) + '? New bookings may be made on this date if it otherwise has availability.',
      'Remove date'
    ).then(function (confirmed) {
      if (!confirmed) return;
      blockedDateActionsInFlight.add(date);
      setBlockedDatesMessage('Removing blocked date…', false);
      getSession().then(function (session) {
        if (!session) throw new Error('Please log in again.');
        return fetch('/api/admin/blocked-dates/' + encodeURIComponent(date), {
          method: 'DELETE',
          headers: authHeaders(session)
        }).then(function (res) {
          return res.json().then(function (data) {
            if (!res.ok) throw new Error(data.error || 'Could not remove that blocked date.');
            return data;
          });
        });
      }).then(function () {
        blockedDateActionsInFlight.delete(date);
        loadBlockedDates('Blocked date removed. New bookings may be made if the date otherwise has availability.');
      }).catch(function (error) {
        blockedDateActionsInFlight.delete(date);
        setBlockedDatesMessage(error.message || 'Could not reach the server.', false);
      });
    });
  }

  function addBlockedDate(event) {
    event.preventDefault();
    var form = $('#blocked-date-form');
    var submit = $('#blocked-date-submit');
    var date = $('#blocked-date-input').value;
    var reason = $('#blocked-reason-input').value.trim();
    submit.disabled = true;
    setBlockedDatesMessage('Saving blocked date…', false);
    getSession().then(function (session) {
      if (!session) throw new Error('Please log in again.');
      return fetch('/api/admin/blocked-dates', {
        method: 'POST',
        headers: Object.assign({ 'Content-Type': 'application/json' }, authHeaders(session)),
        body: JSON.stringify({ blocked_date: date, reason: reason })
      }).then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok) throw new Error(data.error || 'Could not block that date.');
          return data;
        });
      });
    }).then(function () {
      form.reset();
      $('#blocked-date-input').min = todayKey();
      loadBlockedDates('Date blocked. Existing appointments have not been changed.');
    }).catch(function (error) {
      setBlockedDatesMessage(error.message || 'Could not reach the server.', false);
    }).finally(function () {
      submit.disabled = false;
    });
  }

  // ---- TAB 1: bookings -------------------------------------------------------

  function loadBookings() {
    var range = bookingRange();
    var msg = $('#bookings-msg');
    $('#bookings-period-title').textContent = bookingHeading();
    var request = ++bookingRequest;
    msg.textContent = '';
    $('#bookings-list').setAttribute('aria-busy', 'false');
    msg.textContent = 'Loading bookings…';
    $('#bookings-list').setAttribute('aria-busy', 'true');
    getSession().then(function (session) {
      if (!session) return showLogin();
      var url = '/api/admin/bookings?status=' + encodeURIComponent(currentStatus) +
        '&start=' + encodeURIComponent(range.start) +
        '&end=' + encodeURIComponent(range.end);
      return fetch(url, { headers: authHeaders(session) })
        .then(function (res) { return res.json(); })
        .then(function (data) {
          if (request !== bookingRequest) return;
          if (data.error) {
            $('#bookings-list').setAttribute('aria-busy', 'false');
            msg.textContent = data.error;
            return;
          }
          msg.textContent = '';
          $('#bookings-list').setAttribute('aria-busy', 'false');
          var counts = data.statusCounts || {};
          ['paid', 'pending', 'completed'].forEach(function (status) {
            $('#' + status + '-count').textContent = String(Number(counts[status]) || 0);
          });
          var selectedCount = Number(counts[currentStatus]);
          if (!Number.isFinite(selectedCount)) selectedCount = (data.bookings || []).length;
          $('#bookings-count').textContent = selectedCount + ' booking' + (selectedCount === 1 ? '' : 's');
          renderBookings(data.bookings || []);
        });
    }).catch(function () {
      if (request === bookingRequest) {
        $('#bookings-list').setAttribute('aria-busy', 'false');
        msg.textContent = 'Could not load bookings. Please log in again.';
      }
    });
  }

  function serviceLines(booking) {
    var services = Array.isArray(booking.services) ? booking.services : [];
    var lines = services.map(function (line) {
      return line.name + ' ×' + line.count;
    });
    return lines.join(', ') || '—';
  }

  function renderBookings(bookings) {
    var body = $('#bookings-table-body');
    var cards = $('#bookings-cards');
    body.innerHTML = '';
    cards.innerHTML = '';
    if (bookings.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'admin-empty';
      empty.textContent = 'No ' + currentStatus + ' bookings for ' + bookingPeriodLabel() + '.';
      cards.appendChild(empty.cloneNode(true));
      var row = document.createElement('tr');
      var cell = document.createElement('td');
      cell.colSpan = 6;
      cell.appendChild(empty);
      row.appendChild(cell);
      body.appendChild(row);
      return;
    }

    bookings.forEach(function (booking) {
      var actions = document.createElement('div');
      actions.className = 'admin-actions';
      if (booking.status === 'paid') {
        var completeBtn = document.createElement('button');
        completeBtn.type = 'button';
        completeBtn.className = 'admin-btn';
        completeBtn.textContent = 'Mark completed';
        completeBtn.dataset.bookingId = booking.id;
        completeBtn.dataset.bookingAction = 'complete';
        completeBtn.addEventListener('click', function () { act(booking.id, 'complete'); });
        actions.appendChild(completeBtn);
      }
      if (booking.status !== 'cancelled') {
        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'admin-btn is-quiet';
        cancelBtn.textContent = 'Cancel booking';
        cancelBtn.dataset.bookingId = booking.id;
        cancelBtn.dataset.bookingAction = 'cancel';
        cancelBtn.addEventListener('click', function () { act(booking.id, 'cancel'); });
        actions.appendChild(cancelBtn);
      }

      var payment = document.createElement('small');
      payment.className = 'admin-payment-note';
      payment.textContent = booking.status === 'pending' ? 'Payment pending' : 'Paid';

      var chip = document.createElement('span');
      chip.className = 'admin-status-chip is-' + booking.status;
      chip.textContent = booking.status;

      var time = document.createElement('time');
      time.dateTime = booking.appointment_date + 'T' + booking.start_time;
      time.textContent = booking.appointment_date + ' · ' + booking.start_time;

      var row = document.createElement('tr');
      var customer = document.createElement('td');
      var customerName = document.createElement('strong');
      customerName.textContent = booking.name;
      customer.appendChild(customerName);
      var appointment = document.createElement('td');
      appointment.appendChild(time.cloneNode(true));
      var services = document.createElement('td');
      services.textContent = serviceLines(booking);
      var total = document.createElement('td');
      total.className = 'admin-price-cell';
      total.textContent = money(booking.total_price);
      var status = document.createElement('td');
      status.appendChild(chip.cloneNode(true));
      status.appendChild(payment.cloneNode(true));
      var actionCell = document.createElement('td');
      actionCell.appendChild(actions);
      [customer, appointment, services, total, status, actionCell].forEach(function (cell) {
        row.appendChild(cell);
      });
      body.appendChild(row);

      var card = document.createElement('article');
      card.className = 'admin-booking-card';
      var heading = document.createElement('div');
      heading.className = 'admin-booking-card-heading';
      var name = document.createElement('strong');
      name.textContent = booking.name;
      heading.appendChild(name);
      heading.appendChild(chip.cloneNode(true));
      var details = document.createElement('dl');
      [
        ['Appointment', time.textContent],
        ['Services', serviceLines(booking)],
        ['Total', money(booking.total_price)],
        ['Payment', payment.textContent]
      ].forEach(function (pair) {
        var detail = document.createElement('div');
        var label = document.createElement('dt');
        label.textContent = pair[0];
        var value = document.createElement('dd');
        value.textContent = pair[1];
        detail.appendChild(label);
        detail.appendChild(value);
        details.appendChild(detail);
      });
      card.appendChild(heading);
      card.appendChild(details);
      card.appendChild(actions.cloneNode(true));
      // Re-create mobile action handlers because cloned nodes do not keep listeners.
      var mobileActions = card.querySelectorAll('button');
      mobileActions.forEach(function (button) {
        button.dataset.bookingId = booking.id;
        button.dataset.bookingAction = button.textContent === 'Mark completed' ? 'complete' : 'cancel';
        button.addEventListener('click', function () {
          act(booking.id, button.dataset.bookingAction);
        });
      });
      cards.appendChild(card);
    });
  }

  function act(id, action) {
    if (bookingActionsInFlight.has(id)) return;
    if (action === 'cancel') {
      confirmAdminAction(
        'Cancel this booking?',
        'This will cancel the appointment and release its slot. Any payment refund must be handled separately in HitPay.',
        'Cancel booking'
      ).then(function (confirmed) {
        if (confirmed) performBookingAction(id, action);
      });
      return;
    }

    performBookingAction(id, action);
  }

  function performBookingAction(id, action) {
    if (bookingActionsInFlight.has(id)) return;
    bookingActionsInFlight.add(id);
    setBookingActionButtons(id, true);
    var msg = $('#bookings-msg');
    msg.textContent = 'Working…';
    getSession().then(function (session) {
      if (!session) throw new Error('Please log in again.');
      return fetch('/api/admin/bookings/' + encodeURIComponent(id) + '/' + action, {
        method: 'POST',
        headers: authHeaders(session)
      }).then(function (res) {
        return res.json().then(function (data) {
          if (!res.ok) throw new Error(data.error || 'Could not update this booking.');
          return data;
        });
      });
    }).then(function (data) {
      if (data.error) throw new Error(data.error);
      loadBookings();
    }).catch(function (error) {
      bookingActionsInFlight.delete(id);
      setBookingActionButtons(id, false);
      msg.textContent = error.message || 'Could not reach the server.';
    });
  }

  function setBookingActionButtons(id, disabled) {
    document.querySelectorAll('[data-booking-id]').forEach(function (button) {
      if (button.dataset.bookingId !== id) return;
      button.disabled = disabled;
      if (disabled) button.setAttribute('aria-busy', 'true');
      else button.removeAttribute('aria-busy');
    });
  }

  // ---- TAB 2: revenue -------------------------------------------------------

  function loadRevenue() {
    var start = todayKey();
    var msg = $('#revenue-msg');
    var request = ++revenueRequest;
    msg.textContent = '';
    getSession().then(function (session) {
      if (!session) return showLogin();
      var url = '/api/admin/revenue?scope=' + encodeURIComponent(currentScope) +
        '&start=' + encodeURIComponent(start);
      return fetch(url, { headers: authHeaders(session) })
        .then(function (res) { return res.json(); })
        .then(function (data) {
          if (request !== revenueRequest) return;
          if (data.error) { msg.textContent = data.error; return; }
          $('#stat-count').textContent = data.bookingsCount;
          $('#stat-value').textContent = money(data.servicesValue);
          $('#stat-completed').textContent = data.completedCount;
          $('#stat-cancelled').textContent = data.cancelledCount;
          var periodLabel = currentScope === 'week'
            ? 'this week'
            : currentScope === 'month' ? 'this month' : 'today';
          $('#booking-chart-title').textContent = 'Booking activity · ' + periodLabel;
          renderBookingTrend(data.bookingTrend || []);
        });
    }).catch(function () {
      if (request === revenueRequest) msg.textContent = 'Could not load revenue. Please try again.';
    });
  }

  function renderBookingTrend(days) {
    var chart = $('#booking-chart');
    var scroller = $('#booking-chart-scroll');
    chart.innerHTML = '';
    chart.style.setProperty('--chart-day-count', String(days.length));
    chart.style.minWidth = Math.max(100, days.length * 37) + 'px';
    if (days.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'admin-empty';
      empty.textContent = 'No booking activity to display.';
      chart.appendChild(empty);
      return;
    }
    var max = days.reduce(function (highest, day) {
      return Math.max(highest, Number(day.total) || 0);
    }, 0) || 1;
    days.forEach(function (day) {
      var col = document.createElement('div');
      col.className = 'admin-day-column';
      col.tabIndex = 0;
      col.setAttribute('role', 'img');
      col.setAttribute('aria-label',
        day.date + ': ' + day.total + ' bookings, ' + day.completed +
        ' completed, ' + day.cancelled + ' cancelled, ' + day.other + ' other');
      col.title = day.date + ': ' + day.total + ' bookings · ' + day.completed +
        ' completed · ' + day.cancelled + ' cancelled · ' + day.other + ' other';
      var total = document.createElement('span');
      total.className = 'admin-day-total';
      total.textContent = String(day.total);
      var stack = document.createElement('span');
      stack.className = 'admin-day-stack';
      [
        ['completed', day.completed],
        ['cancelled', day.cancelled],
        ['other', day.other]
      ].forEach(function (entry) {
        var segment = document.createElement('span');
        segment.className = 'admin-day-segment is-' + entry[0];
        segment.style.height = ((Number(entry[1]) || 0) / max * 100) + '%';
        stack.appendChild(segment);
      });
      var label = document.createElement('span');
      label.className = 'admin-day-label';
      label.textContent = day.date.slice(5);
      label.title = day.date;
      col.appendChild(total);
      col.appendChild(stack);
      col.appendChild(label);
      chart.appendChild(col);
    });
    scroller.scrollLeft = 0;
  }

  // ---- Login / logout ------------------------------------------------------

  function login() {
    var msg = $('#login-msg');
    var email = $('#admin-email').value.trim();
    var password = $('#admin-password').value;
    var submit = $('#login-submit');
    if (!email || !password) {
      msg.textContent = 'Enter your email and password.';
      return;
    }
    msg.textContent = '';
    submit.disabled = true;
    submit.textContent = 'Signing in…';
    submit.setAttribute('aria-busy', 'true');
    supabaseClient.auth.signInWithPassword({ email: email, password: password })
      .then(function (result) {
        if (result.error) {
          msg.textContent = 'Login failed. Check your email and password.';
          return;
        }
        showApp(email);
      })
      .catch(function () { msg.textContent = 'Login failed. Please try again.'; })
      .finally(function () {
        submit.disabled = false;
        submit.textContent = 'Log in';
        submit.removeAttribute('aria-busy');
      });
  }

  function logout() {
    supabaseClient.auth.signOut().then(function () { showLogin(); });
  }

  // ---- Wiring ---------------------------------------------------------------

  function init() {
    createClient().then(function (client) {
      supabaseClient = client;
      return getSession();
    }).then(function (session) {
      if (session) showApp(session.user.email || '');
      else showLogin();
    }).catch(function () {
      // Not logged in: /api/admin/config answered 401.
      showLogin();
    });

    $('#login-form').addEventListener('submit', function (event) {
      event.preventDefault();
      login();
    });
    $('#password-toggle').addEventListener('click', function () {
      var password = $('#admin-password');
      var visible = password.type === 'password';
      password.type = visible ? 'text' : 'password';
      this.textContent = visible ? 'Hide' : 'Show';
      this.setAttribute('aria-label', visible ? 'Hide password' : 'Show password');
      this.setAttribute('aria-pressed', String(visible));
    });
    $('#admin-logout').addEventListener('click', logout);

    document.querySelectorAll(
      '#tab-bookings, #tab-revenue, #tab-blocked-dates, #mobile-tab-bookings, #mobile-tab-revenue, #mobile-tab-blocked-dates'
    ).forEach(function (link) {
      link.addEventListener('click', function (event) {
        event.preventDefault();
        showRoute(link.getAttribute('href'), true);
      });
    });
    $('#blocked-date-form').addEventListener('submit', addBlockedDate);
    $('#blocked-date-input').min = todayKey();
    $('#blocked-dates-refresh').addEventListener('click', loadBlockedDates);
    window.addEventListener('popstate', function () {
      if (!$('#app-view').hidden) showRoute(window.location.pathname, false);
    });

    document.querySelectorAll('[data-status]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('[data-status]').forEach(function (b) {
          var active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        currentStatus = btn.dataset.status;
        loadBookings();
      });
    });

    document.querySelectorAll('[data-period]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('[data-period]').forEach(function (b) {
          var active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        currentBookingPeriod = btn.dataset.period;
        loadBookings();
      });
    });
    document.querySelectorAll('[data-scope]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        document.querySelectorAll('[data-scope]').forEach(function (b) {
          var active = b === btn;
          b.classList.toggle('active', active);
          b.setAttribute('aria-pressed', String(active));
        });
        currentScope = btn.dataset.scope;
        loadRevenue();
      });
    });
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
