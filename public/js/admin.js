// Admin page. Login uses Supabase Auth (email + password, no signup
// anywhere). All booking and revenue data is fetched from THIS server's
// admin API with the session access token; the server verifies the
// token again before returning anything.
(function () {
  'use strict';

  var $ = function (sel) { return document.querySelector(sel); };

  var supabaseClient = null;
  var currentStatus = 'pending';
  var currentScope = 'day';

  function money(value) {
    return '₱' + Number(value || 0).toLocaleString('en-PH');
  }

  function pad2(n) { return String(n).padStart(2, '0'); }
  function todayKey() {
    var d = new Date();
    return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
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
    $('#admin-greeting').textContent = 'Logged in as ' + email + '. Manage today\u2019s bookings and check revenue.';
    var dateInput = $('#admin-date');
    if (!dateInput.value) dateInput.value = todayKey();
    var startInput = $('#revenue-start');
    if (!startInput.value) startInput.value = todayKey();
    loadBookings();
    loadRevenue();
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

  // ---- TAB 1: bookings -------------------------------------------------------

  function loadBookings() {
    var date = $('#admin-date').value;
    var msg = $('#bookings-msg');
    msg.textContent = '';
    getSession().then(function (session) {
      if (!session) return showLogin();
      var url = '/api/admin/bookings?status=' + encodeURIComponent(currentStatus) +
        '&date=' + encodeURIComponent(date);
      return fetch(url, { headers: authHeaders(session) })
        .then(function (res) { return res.json(); })
        .then(function (data) {
          if (data.error) { msg.textContent = data.error; return; }
          $('#bookings-count').textContent = data.dayCount === null
            ? data.bookings.length + ' booking' + (data.bookings.length === 1 ? '' : 's')
            : 'Bookings on ' + date + ': ' + data.dayCount + ' today overall';
          renderBookings(data.bookings || []);
        });
    }).catch(function () {
      msg.textContent = 'Could not load bookings. Please log in again.';
    });
  }

  function serviceLines(booking) {
    var lines = [];
    try {
      var services = booking.services || [];
      services.forEach(function (line) {
        lines.push(line.name + ' ×' + line.count);
      });
    } catch (e) { /* services is a json column; ignore parse issues */ }
    return lines.join(', ') || '—';
  }

  function minutesLabel(minutes) {
    minutes = Number(minutes) || 0;
    var h = Math.floor(minutes / 60);
    var m = minutes % 60;
    if (m === 0) { return h + (h === 1 ? ' hour' : ' hours'); }
    if (h === 0) { return m + ' min'; }
    return h + 'h ' + m + 'm';
  }

  function renderBookings(bookings) {
    var list = $('#bookings-list');
    list.innerHTML = '';
    if (bookings.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'admin-empty';
      empty.textContent = 'No ' + currentStatus + ' bookings for this date.';
      list.appendChild(empty);
      return;
    }

    bookings.forEach(function (booking) {
      var card = document.createElement('article');
      card.className = 'admin-card';

      var top = document.createElement('div');
      top.className = 'admin-card-top';
      var strong = document.createElement('strong');
      strong.textContent = booking.name;
      var chip = document.createElement('span');
      chip.className = 'admin-status-chip' + (booking.status === 'completed' ? ' is-completed' : '');
      chip.textContent = booking.status;
      top.appendChild(strong);
      top.appendChild(chip);

      var rows = document.createElement('div');
      rows.className = 'admin-rows';
      var remaining = (Number(booking.total_price) || 0) - (Number(booking.deposit_amount) || 0);
      var items = [
        ['Email', booking.email],
        ['Mobile', booking.mobile],
        ['Services', serviceLines(booking)],
        ['Date', booking.appointment_date],
        ['Start time', booking.start_time],
        ['Total appointment time', minutesLabel(booking.duration_minutes)],
        ['Total price', money(booking.total_price)],
        ['Paid online', money((Number(booking.deposit_amount) || 0) + (Number(booking.platform_fee) || 0))],
        ['Remaining at salon', money(remaining)]
      ];
      items.forEach(function (pair) {
        var row = document.createElement('div');
        var label = document.createElement('span');
        label.textContent = pair[0];
        var value = document.createElement('strong');
        value.textContent = pair[1];
        row.appendChild(label);
        row.appendChild(value);
        rows.appendChild(row);
      });

      var actions = document.createElement('div');
      actions.className = 'admin-actions';
      if (booking.status === 'paid') {
        var completeBtn = document.createElement('button');
        completeBtn.type = 'button';
        completeBtn.className = 'admin-btn';
        completeBtn.textContent = 'Mark completed';
        completeBtn.addEventListener('click', function () { act(booking.id, 'complete'); });
        actions.appendChild(completeBtn);
      }
      if (booking.status !== 'cancelled') {
        var cancelBtn = document.createElement('button');
        cancelBtn.type = 'button';
        cancelBtn.className = 'admin-btn is-quiet';
        cancelBtn.textContent = 'Cancel booking';
        cancelBtn.addEventListener('click', function () { act(booking.id, 'cancel'); });
        actions.appendChild(cancelBtn);
      }

      card.appendChild(top);
      card.appendChild(rows);
      card.appendChild(actions);
      list.appendChild(card);
    });
  }

  function act(id, action) {
    var msg = $('#bookings-msg');
    msg.textContent = 'Working…';
    getSession().then(function (session) {
      if (!session) return showLogin();
      return fetch('/api/admin/bookings/' + encodeURIComponent(id) + '/' + action, {
        method: 'POST',
        headers: authHeaders(session)
      }).then(function (res) { return res.json(); })
        .then(function (data) {
          msg.textContent = data.error || 'Done.';
          loadBookings();
        });
    }).catch(function () {
      msg.textContent = 'Could not reach the server.';
    });
  }

  // ---- TAB 2: revenue -------------------------------------------------------

  function loadRevenue() {
    var start = $('#revenue-start').value;
    getSession().then(function (session) {
      if (!session) return showLogin();
      var url = '/api/admin/revenue?scope=' + encodeURIComponent(currentScope) +
        '&start=' + encodeURIComponent(start);
      return fetch(url, { headers: authHeaders(session) })
        .then(function (res) { return res.json(); })
        .then(function (data) {
          if (data.error) return;
          $('#stat-count').textContent = data.bookingsCount;
          $('#stat-online').textContent = money(data.onlineCollected);
          $('#stat-value').textContent = money(data.servicesValue);
          $('#stat-remaining').textContent = money(data.remainingAtSalon);
          renderGraph(data.graph || []);
        });
    }).catch(function () { /* network error; numbers stay as-is */ });
  }

  function renderGraph(buckets) {
    var bars = $('#revenue-bars');
    bars.innerHTML = '';
    if (buckets.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'admin-empty';
      empty.textContent = 'No earnings in this period yet.';
      bars.appendChild(empty);
      return;
    }
    var max = 0;
    buckets.forEach(function (b) { max = Math.max(max, b.value); });
    if (max === 0) max = 1;
    buckets.forEach(function (b) {
      var col = document.createElement('div');
      col.className = 'admin-bar-col';
      var bar = document.createElement('div');
      bar.className = 'admin-bar';
      bar.style.height = Math.max(3, Math.round((b.value / max) * 150)) + 'px';
      bar.title = b.label + ': ' + money(b.value);
      var label = document.createElement('span');
      label.className = 'admin-bar-label';
      label.textContent = b.label;
      col.appendChild(bar);
      col.appendChild(label);
      bars.appendChild(col);
    });
  }

  // ---- Login / logout ------------------------------------------------------

  function login() {
    var msg = $('#login-msg');
    var email = $('#admin-email').value.trim();
    var password = $('#admin-password').value;
    if (!email || !password) {
      msg.textContent = 'Enter your email and password.';
      return;
    }
    msg.textContent = 'Logging in…';
    supabaseClient.auth.signInWithPassword({ email: email, password: password })
      .then(function (result) {
        if (result.error) {
          msg.textContent = 'Login failed. Check your email and password.';
          return;
        }
        showApp(email);
      })
      .catch(function () { msg.textContent = 'Login failed. Please try again.'; });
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
    $('#admin-logout').addEventListener('click', logout);

    $('#tab-bookings').addEventListener('click', function () {
      $('#tab-bookings').classList.add('active');
      $('#tab-revenue').classList.remove('active');
      $('#view-bookings').hidden = false;
      $('#view-revenue').hidden = true;
      loadBookings();
    });
    $('#tab-revenue').addEventListener('click', function () {
      $('#tab-revenue').classList.add('active');
      $('#tab-bookings').classList.remove('active');
      $('#view-revenue').hidden = false;
      $('#view-bookings').hidden = true;
      loadRevenue();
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

    $('#admin-date').addEventListener('change', loadBookings);
    $('#revenue-start').addEventListener('change', loadRevenue);
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
