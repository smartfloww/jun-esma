// Book Now page: 3 steps with a small server conversation.
// The SERVER is the judge of everything; this script only shows what
// the server allows and never decides availability or prices by itself.

(function () {
  'use strict';

  var SERVICES_URL = '/api/services';
  var AVAILABILITY_URL = '/api/availability';
  var BOOKING_URL = '/api/bookings';

  var DEPOSIT = 100;            // also from the server config
  var FEE = 10;                 // also from the server config
  var STEP_MINUTES = 30;
  var OPEN_MINUTES = 9 * 60;
  var CLOSE_MINUTES = 19 * 60;
  var MAX_BOOKING_MINUTES = CLOSE_MINUTES - OPEN_MINUTES;
  var CLOSED_WEEKDAY = 1;       // Monday
  var TIMEZONE = 'Asia/Manila'; // all times are Philippines time
  // Booking state.
  var cart = {};        // name -> { service, count }
  var selectedDate = null;
  var selectedTime = null;
  var step = 1;
  var servicesData = [];
  var calendarMonth = null; // set in init after "today" is known
  var today = manilaToday();

  // "Today" as seen in the Philippines, whatever timezone the visitor
  // is in. The server judges everything in Manila time; the calendar
  // must agree with it.
  function manilaToday() {
    var parts = new Intl.DateTimeFormat('en-CA', {
      timeZone: TIMEZONE, year: 'numeric', month: '2-digit', day: '2-digit'
    }).format(new Date());
    var bits = parts.split('-').map(Number);
    return new Date(bits[0], bits[1] - 1, bits[2]);
  }

  var $ = function (sel) { return document.querySelector(sel); };

  function money(value) {
    return '₱' + Number(value).toLocaleString('en-PH');
  }

  function minutesToLabel(minutes) {
    var h = Math.floor(minutes / 60);
    var m = minutes % 60;
    if (m === 0) { return h + (h === 1 ? ' hour' : ' hours'); }
    if (h === 0) { return m + ' min'; }
    return h + 'h ' + m + 'm';
  }

  function pad2(n) { return String(n).padStart(2, '0'); }
  function dateKey(d) { return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); }
  function timeLabel(minutes) { return pad2(Math.floor(minutes / 60)) + ':' + pad2(minutes % 60); }

  // Total duration of the current cart.
  function totalMinutes() {
    var total = 0;
    Object.keys(cart).forEach(function (name) {
      total += cart[name].service.minutes * cart[name].count;
    });
    return total;
  }

  function totalPrice() {
    var total = 0;
    Object.keys(cart).forEach(function (name) {
      total += cart[name].service.price * cart[name].count;
    });
    return total;
  }

  function totalServiceCount() {
    return Object.keys(cart).reduce(function (total, name) {
      return total + cart[name].count;
    }, 0);
  }

  // ---- STEP 1: service selection ---------------------------------------

  function renderServices() {
    var container = $('#service-categories');
    var byCategory = {};
    servicesData.forEach(function (service) {
      if (!byCategory[service.category]) byCategory[service.category] = [];
      byCategory[service.category].push(service);
    });

    Object.keys(byCategory).forEach(function (category) {
      var section = document.createElement('section');
      section.className = 'booking-category';
      var heading = document.createElement('div');
      heading.className = 'category-heading';
      var h2 = document.createElement('h2');
      h2.textContent = category;
      heading.appendChild(h2);
      section.appendChild(heading);

      byCategory[category].forEach(function (service) {
        var row = document.createElement('button');
        row.type = 'button';
        row.className = 'pick-row service-row';
        row.setAttribute('aria-label', 'Add ' + service.name + ' to your booking');

        var left = document.createElement('span');
        var nameSpan = document.createElement('span');
        nameSpan.className = 'pick-name';
        nameSpan.textContent = service.name;
        var count = document.createElement('span');
        count.className = 'pick-count is-zero';
        count.textContent = '0';
        left.appendChild(nameSpan);
        left.appendChild(count);

        var right = document.createElement('span');
        right.className = 'service-meta';
        var dur = document.createElement('small');
        dur.textContent = service.minutes + ' min';
        var price = document.createElement('strong');
        price.textContent = money(service.price);
        right.appendChild(dur);
        right.appendChild(price);

        var minus = document.createElement('button');
        minus.type = 'button';
        minus.className = 'minus-btn';
        minus.textContent = '−';
        minus.setAttribute('aria-label', 'Remove one ' + service.name);
        minus.addEventListener('click', function (event) {
          event.stopPropagation();
          removeOne(service);
        });

        row.appendChild(left);
        row.appendChild(right);
        row.appendChild(minus);
        row.addEventListener('click', function () { addOne(service); });
        section.appendChild(row);
      });
      container.appendChild(section);
    });
  }

  function addOne(service) {
    if (totalMinutes() + Number(service.minutes) > MAX_BOOKING_MINUTES) {
      var msg = $('#service-msg');
      msg.textContent = 'This would exceed the 10-hour booking limit (9:00 AM–7:00 PM). Remove a service before adding this one.';
      msg.className = 'booking-msg is-error';
      return;
    }
    $('#service-msg').textContent = '';
    $('#service-msg').className = 'booking-msg';
    if (!cart[service.name]) cart[service.name] = { service: service, count: 0 };
    cart[service.name].count += 1;
    renderCart();
  }

  function removeOne(service) {
    var entry = cart[service.name];
    if (!entry) return;
    $('#service-msg').textContent = '';
    $('#service-msg').className = 'booking-msg';
    entry.count -= 1;
    if (entry.count <= 0) delete cart[service.name];
    renderCart();
  }

  function renderCart() {
    var names = Object.keys(cart);
    // Update per-row counters.
    document.querySelectorAll('.pick-row').forEach(function (row) {
      var nameSpan = row.querySelector('.pick-name');
      var count = row.querySelector('.pick-count');
      var entry = cart[nameSpan.textContent];
      var c = entry ? entry.count : 0;
      count.textContent = String(c);
      count.classList.toggle('is-zero', c === 0);
      row.classList.toggle('has-count', c > 0);
    });

    // Summary lines.
    var lines = $('#summary-lines');
    lines.innerHTML = '';
    if (names.length === 0) {
      var empty = document.createElement('p');
      empty.className = 'summary-empty';
      empty.textContent = 'No services selected yet.';
      lines.appendChild(empty);
    } else {
      names.forEach(function (name) {
        var entry = cart[name];
        var line = document.createElement('div');
        line.className = 'summary-line';
        var left = document.createElement('span');
        left.textContent = name;
        var right = document.createElement('span');
        right.className = 'line-count';
        right.textContent = '×' + entry.count;
        line.appendChild(left);
        line.appendChild(right);
        lines.appendChild(line);
      });
    }

    var has = names.length > 0;
    $('#summary-totals').hidden = !has;
    if (has) {
      $('#summary-time').textContent = minutesToLabel(totalMinutes()) + ' (' + totalMinutes() + ' minutes)';
      $('#summary-price').textContent = money(totalPrice());
    }
    $('#next-btn').disabled = !has;
    if (step === 1) updateStepUI();
  }

  // ---- STEP 2: calendar and times ---------------------------------------

  var MONTHS = ['January', 'February', 'March', 'April', 'May', 'June',
    'July', 'August', 'September', 'October', 'November', 'December'];

  function renderCalendar() {
    var cal = $('#calendar');
    cal.innerHTML = '';

    var nav = document.createElement('div');
    nav.className = 'cal-nav';
    var prev = document.createElement('button');
    prev.type = 'button';
    prev.className = 'cal-nav-btn';
    prev.textContent = '← Earlier';
    prev.disabled = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1) <=
      new Date(today.getFullYear(), today.getMonth() + 1, 1);
    prev.addEventListener('click', function () {
      calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() - 1, 1);
      renderCalendar();
    });
    var label = document.createElement('div');
    label.className = 'cal-label';
    var strong = document.createElement('strong');
    strong.textContent = MONTHS[calendarMonth.getMonth()] + ' ' + calendarMonth.getFullYear();
    label.appendChild(strong);
    var next = document.createElement('button');
    next.type = 'button';
    next.className = 'cal-nav-btn';
    next.textContent = 'Later →';
    next.addEventListener('click', function () {
      calendarMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 1);
      renderCalendar();
    });
    nav.appendChild(prev);
    nav.appendChild(label);
    nav.appendChild(next);
    cal.appendChild(nav);

    var dowList = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
    dowList.forEach(function (d) {
      var el = document.createElement('span');
      el.className = 'cal-dow';
      el.textContent = d;
      cal.appendChild(el);
    });

    // First day of the month; find its weekday (Mon = 0).
    var first = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), 1);
    var offset = (first.getDay() + 6) % 7;

    var daysInMonth = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth() + 1, 0).getDate();
    for (var i = 0; i < offset; i++) {
      var blank = document.createElement('span');
      blank.className = 'cal-day is-out';
      blank.textContent = '';
      cal.appendChild(blank);
    }
    for (var day = 1; day <= daysInMonth; day++) {
      var d = new Date(calendarMonth.getFullYear(), calendarMonth.getMonth(), day);
      cal.appendChild(makeDayButton(d));
    }
  }

  function makeDayButton(d) {
    var key = dateKey(d);
    var el = document.createElement('button');
    el.type = 'button';
    el.className = 'cal-day';
    el.textContent = String(d.getDate());
    el.setAttribute('aria-label', key);
    if (key === dateKey(today)) el.classList.add('is-today');
    if (key === selectedDate) el.classList.add('is-selected');

    var isPast = key < dateKey(today);
    var isMonday = d.getDay() === CLOSED_WEEKDAY;
    if (isPast || isMonday) {
      el = convertToDisabled(el, isMonday ? 'Closed on Monday' : 'Past date');
    } else {
      el.addEventListener('click', function () {
        selectedDate = key;
        selectedTime = null;
        renderCalendar();
        loadTimes();
      });
    }
    return el;
  }

  function convertToDisabled(buttonEl, reason) {
    var span = document.createElement('span');
    span.className = buttonEl.className;
    span.textContent = buttonEl.textContent;
    span.setAttribute('aria-label', reason);
    return span;
  }

  function loadTimes() {
    var grid = $('#time-grid');
    var msg = $('#time-msg');
    grid.innerHTML = '';
    msg.textContent = 'Checking available times…';
    msg.className = 'booking-msg';

    fetch(AVAILABILITY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: selectedDate,
        services: Object.keys(cart).map(function (name) {
          return { name: name, count: cart[name].count };
        })
      })
    }).then(function (res) { return res.json(); }).then(function (data) {
      if (data.error) {
        msg.textContent = 'Could not load times. Please try again.';
        msg.className = 'booking-msg is-error';
        return;
      }
      renderTimes(data.times || []);
    }).catch(function () {
      msg.textContent = 'Could not load times. Please try again.';
      msg.className = 'booking-msg is-error';
    });
  }

  function renderTimes(times) {
    var grid = $('#time-grid');
    var msg = $('#time-msg');
    grid.innerHTML = '';
    var allowed = {};
    times.forEach(function (t) { allowed[t] = true; });

    var any = false;
    for (var m = OPEN_MINUTES; m <= CLOSE_MINUTES; m += STEP_MINUTES) {
      var label = timeLabel(m);
      var slot = document.createElement('button');
      slot.type = 'button';
      slot.className = 'time-slot';
      slot.textContent = label;
      if (allowed[label]) {
        any = true;
        if (label === selectedTime) slot.classList.add('is-selected');
        slot.addEventListener('click', function () {
          selectedTime = this.textContent;
          renderTimes(times);
          updateStepUI();
        });
      } else {
        slot.classList.add('is-disabled');
        slot.disabled = true;
      }
      grid.appendChild(slot);
    }

    if (any) {
      msg.textContent = '';
      msg.className = 'booking-msg';
    } else {
      msg.textContent = 'No free time this day. Please choose another date.';
      msg.className = 'booking-msg is-error';
    }
    updateStepUI();
  }

  // ---- STEP 3: details and pay ------------------------------------------

  function payNow() {
    var msg = $('#form-msg');
    var btn = $('#pay-btn');
    var name = $('#field-name').value.trim();
    var email = $('#field-email').value.trim();
    var mobile = $('#field-mobile').value.trim();

    if (!name) { msg.textContent = 'Please enter your full name.'; msg.className = 'booking-msg is-error'; return; }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) { msg.textContent = 'Please enter a valid email address.'; msg.className = 'booking-msg is-error'; return; }
    if (mobile.length < 7) { msg.textContent = 'Please enter your mobile number.'; msg.className = 'booking-msg is-error'; return; }

    msg.textContent = 'Booking your slot…';
    msg.className = 'booking-msg';
    btn.disabled = true;

    fetch(BOOKING_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        services: Object.keys(cart).map(function (n) { return { name: n, count: cart[n].count }; }),
        date: selectedDate,
        time: selectedTime,
        name: name,
        email: email,
        mobile: mobile
      })
    }).then(function (res) {
      return res.json().then(function (data) { return { ok: res.ok, data: data }; });
    }).then(function (result) {
      if (result.ok && result.data.checkoutUrl) {
        window.location.href = result.data.checkoutUrl; // HitPay checkout
        return;
      }
      btn.disabled = false;
      if (result.data && result.data.reason === 'taken') {
        msg.innerHTML = '';
        msg.className = 'booking-msg is-error';
        msg.textContent = result.data.error;
        var back = document.createElement('a');
        back.className = 'text-link';
        back.href = '/book';
        back.textContent = 'Pick another time';
        msg.appendChild(document.createElement('br'));
        msg.appendChild(back);
      } else if (result.data && result.data.reason === 'payment_failed') {
        msg.textContent = result.data.error;
        msg.className = 'booking-msg is-error';
      } else {
        msg.textContent = (result.data && result.data.error) || 'Something went wrong. Please try again.';
        msg.className = 'booking-msg is-error';
      }
    }).catch(function () {
      btn.disabled = false;
      msg.textContent = 'Could not reach the server. Please try again.';
      msg.className = 'booking-msg is-error';
    });
  }

  // ---- Steps wiring ------------------------------------------------------

  function updateStepUI() {
    document.querySelectorAll('.booking-step').forEach(function (el) {
      el.classList.toggle('is-active', Number(el.dataset.step) === step);
    });
    $('#step-1').hidden = step !== 1;
    $('#step-2').hidden = step !== 2;
    $('#step-3').hidden = step !== 3;

    var next = $('#next-btn');
    var back = $('#back-btn');
    back.hidden = step === 1;
    if (step === 1) {
      next.disabled = totalServiceCount() === 0;
      next.textContent = '';
      next.appendChild(document.createTextNode('Next '));
      var arrow = document.createElement('span');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '↗';
      next.appendChild(arrow);
    } else if (step === 2) {
      var ready = Boolean(selectedDate && selectedTime);
      next.disabled = !ready;
      next.textContent = '';
      next.appendChild(document.createTextNode('Next '));
      var arrow2 = document.createElement('span');
      arrow2.setAttribute('aria-hidden', 'true');
      arrow2.textContent = '↗';
      next.appendChild(arrow2);
    } else {
      next.hidden = true; // on step 3 the Pay button continues
    }
    if (step === 3) next.hidden = true; else next.hidden = false;

    var when = $('#summary-when');
    when.hidden = !(selectedDate && selectedTime);
    $('#summary-when-value').textContent = selectedDate && selectedTime
      ? selectedDate + ' · ' + selectedTime
      : '';
  }

  function goTo(newStep) {
    step = newStep;
    updateStepUI();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---- Start ------------------------------------------------------------

  function init() {
    calendarMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    fetch(SERVICES_URL).then(function (res) { return res.json(); }).then(function (data) {
      servicesData = data.services || [];
      renderServices();
      renderCart();
    });

    $('#next-btn').addEventListener('click', function () {
      if (step === 1 && totalServiceCount() > 0) {
        goTo(2);
        // Times depend on the cart, so always fetch them fresh.
        if (selectedDate) loadTimes();
        renderCalendar();
      } else if (step === 2 && selectedDate && selectedTime) {
        goTo(3);
      }
    });
    $('#back-btn').addEventListener('click', function () {
      if (step === 2) { selectedTime = null; }
      goTo(step - 1);
      if (step === 2) { selectedTime = null; loadTimes(); renderCalendar(); }
    });
    $('#details-form').addEventListener('submit', function (event) {
      event.preventDefault();
      payNow();
    });
    renderCalendar();
    updateStepUI();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
