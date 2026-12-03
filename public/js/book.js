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
  var expandedCategory = null;
  var availabilityRequestId = 0;
  var availabilityLoading = false;
  var blockedDates = {};
  var blockedDatesLoaded = false;
  var submissionPending = false;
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

  function categoryServiceCount(category) {
    return Object.keys(cart).reduce(function (total, name) {
      return total + (cart[name].service.category === category ? cart[name].count : 0);
    }, 0);
  }

  function scrollIntoViewIfNeeded(element) {
    if (!element) return;
    var bounds = element.getBoundingClientRect();
    var header = document.querySelector('.site-header');
    var topInset = header ? header.getBoundingClientRect().bottom : 0;
    var bottomInset = window.innerHeight;
    var summary = document.querySelector('.booking-summary');
    if (summary && getComputedStyle(summary).position === 'fixed') {
      bottomInset = Math.min(bottomInset, summary.getBoundingClientRect().top);
    }
    if (bounds.top >= topInset && bounds.bottom <= bottomInset) return;
    var reduceMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    element.scrollIntoView({
      block: 'nearest',
      behavior: reduceMotion ? 'auto' : 'smooth'
    });
  }

  function setExpandedCategory(category) {
    expandedCategory = expandedCategory === category ? null : category;
    document.querySelectorAll('.booking-category').forEach(function (section) {
      var isExpanded = section.dataset.category === expandedCategory;
      section.classList.toggle('is-collapsed', !isExpanded);
      section.querySelector('.category-toggle').setAttribute('aria-expanded', String(isExpanded));
      if (isExpanded) {
        var panel = section.querySelector('.category-panel');
        window.setTimeout(function () { scrollIntoViewIfNeeded(panel); }, 300);
      }
    });
  }

  // ---- STEP 1: service selection ---------------------------------------

  function renderServices() {
    var container = $('#service-categories');
    var byCategory = {};
    container.innerHTML = '';
    servicesData.forEach(function (service) {
      if (!byCategory[service.category]) byCategory[service.category] = [];
      byCategory[service.category].push(service);
    });

    Object.keys(byCategory).forEach(function (category, categoryIndex) {
      var section = document.createElement('section');
      section.className = 'booking-category is-collapsed';
      section.dataset.category = category;
      var heading = document.createElement('h3');
      heading.className = 'category-heading';
      var toggle = document.createElement('button');
      toggle.type = 'button';
      toggle.className = 'category-toggle';
      toggle.setAttribute('aria-expanded', 'false');
      toggle.setAttribute('aria-controls', 'category-panel-' + categoryIndex);
      var title = document.createElement('span');
      title.className = 'category-title';
      title.textContent = category;
      var selectionCount = document.createElement('span');
      selectionCount.className = 'category-selection-count';
      var chevron = document.createElement('span');
      chevron.className = 'category-chevron';
      chevron.setAttribute('aria-hidden', 'true');
      chevron.textContent = '＋';
      toggle.appendChild(title);
      toggle.appendChild(selectionCount);
      toggle.appendChild(chevron);
      toggle.addEventListener('click', function () { setExpandedCategory(category); });
      heading.appendChild(toggle);
      section.appendChild(heading);

      var panel = document.createElement('div');
      panel.className = 'category-panel';
      panel.id = 'category-panel-' + categoryIndex;
      panel.setAttribute('role', 'region');
      panel.setAttribute('aria-label', category + ' services');
      var panelInner = document.createElement('div');
      panelInner.className = 'category-panel-inner';
      byCategory[category].forEach(function (service) {
        var row = document.createElement('div');
        row.className = 'pick-row service-row';
        row.setAttribute('role', 'group');
        row.setAttribute('aria-label', service.name);

        var select = document.createElement('button');
        select.type = 'button';
        select.className = 'service-select';
        select.setAttribute('aria-label', 'Add ' + service.name + ' to your booking');
        select.setAttribute('aria-pressed', 'false');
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

        select.appendChild(left);
        select.appendChild(right);
        row.appendChild(select);
        row.appendChild(minus);
        select.addEventListener('click', function () { addOne(service); });
        panelInner.appendChild(row);
      });
      panel.appendChild(panelInner);
      section.appendChild(panel);
      container.appendChild(section);
    });
    renderCart();
  }

  function addOne(service) {
    var selectedMinutes = totalMinutes();
    var nextTotalMinutes = selectedMinutes + Number(service.minutes);
    if (nextTotalMinutes > MAX_BOOKING_MINUTES) {
      var msg = $('#service-msg');
      msg.textContent = 'Your selection is already ' + minutesToLabel(selectedMinutes) +
        '. Adding ' + service.name + ' would bring it to ' + minutesToLabel(nextTotalMinutes) +
        ', over the 10-hour daily maximum. Remove a service before adding this one.';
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
      var select = row.querySelector('.service-select');
      select.setAttribute('aria-pressed', String(c > 0));
      select.setAttribute('aria-label', c > 0
        ? 'Add another ' + nameSpan.textContent + ' to your booking. ' + c + ' selected.'
        : 'Add ' + nameSpan.textContent + ' to your booking');
    });

    document.querySelectorAll('.booking-category').forEach(function (section) {
      var count = categoryServiceCount(section.dataset.category);
      var label = section.querySelector('.category-selection-count');
      label.textContent = count ? count + ' selected' : 'No selections';
      label.classList.toggle('has-selection', count > 0);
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
        var description = document.createElement('span');
        description.className = 'summary-service-name';
        description.textContent = name;
        var details = document.createElement('small');
        details.textContent = entry.count + ' × ' + minutesToLabel(entry.service.minutes);
        description.appendChild(details);
        var price = document.createElement('span');
        price.className = 'line-count';
        price.textContent = money(entry.service.price * entry.count);
        line.appendChild(description);
        line.appendChild(price);
        lines.appendChild(line);
      });
    }

    var has = names.length > 0;
    $('#summary-totals').hidden = !has;
    if (has) {
      $('#summary-time').textContent = minutesToLabel(totalMinutes()) + ' (' + totalMinutes() + ' minutes)';
      $('#summary-price').textContent = money(totalPrice());
      $('#summary-quick-price').textContent = money(totalPrice());
      $('#summary-quick-time').textContent = minutesToLabel(totalMinutes()) +
        (selectedDate && selectedTime ? ' · ' + selectedDate + ' at ' + selectedTime : ' total');
    } else {
      $('#summary-quick-price').textContent = 'Choose services';
      $('#summary-quick-time').textContent = 'Your appointment time will appear here';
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
    el.setAttribute('aria-pressed', String(key === selectedDate));
    if (key === dateKey(today)) el.classList.add('is-today');
    if (key === selectedDate) el.classList.add('is-selected');

    var isPast = key < dateKey(today);
    var isMonday = d.getDay() === CLOSED_WEEKDAY;
    if (!blockedDatesLoaded || isPast || isMonday || blockedDates[key]) {
      var reason = !blockedDatesLoaded
        ? 'Checking availability'
        : blockedDates[key] ? 'Blocked date' : isMonday ? 'Closed on Monday' : 'Past date';
      el = convertToDisabled(el, reason);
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
    span.setAttribute('aria-label', buttonEl.getAttribute('aria-label') + ', ' + reason);
    span.title = reason;
    return span;
  }

  function loadBlockedDates() {
    var msg = $('#blocked-date-msg');
    msg.textContent = 'Checking unavailable dates…';
    msg.className = 'booking-msg';
    blockedDatesLoaded = false;
    renderCalendar();
    fetch('/api/blocked-dates').then(function (res) {
      return res.json().then(function (data) {
        if (!res.ok) throw new Error(data.error || 'Could not load unavailable dates.');
        return data;
      });
    }).then(function (data) {
      if (!data || !Array.isArray(data.blockedDates)) {
        throw new Error('Could not load unavailable dates.');
      }
      blockedDates = {};
      data.blockedDates.forEach(function (date) {
        blockedDates[date] = true;
      });
      blockedDatesLoaded = true;
      msg.textContent = '';
      msg.className = 'booking-msg';
      renderCalendar();
    }).catch(function () {
      blockedDatesLoaded = false;
      msg.textContent = 'Could not check unavailable dates. Please retry before choosing a date. ';
      msg.className = 'booking-msg is-error';
      var retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'text-link';
      retry.textContent = 'Retry';
      retry.addEventListener('click', loadBlockedDates);
      msg.appendChild(retry);
      renderCalendar();
    });
  }

  function markDateBlocked(date) {
    blockedDates[date] = true;
    if (selectedDate === date) {
      selectedDate = null;
      selectedTime = null;
    }
    renderCalendar();
    updateStepUI();
  }

  function loadTimes(continueToDetails) {
    var grid = $('#time-grid');
    var msg = $('#time-msg');
    var requestId = ++availabilityRequestId;
    grid.innerHTML = '';
    availabilityLoading = true;
    msg.textContent = 'Checking available times…';
    msg.className = 'booking-msg';
    updateStepUI();
    scrollIntoViewIfNeeded(grid);

    fetch(AVAILABILITY_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        date: selectedDate,
        services: Object.keys(cart).map(function (name) {
          return { name: name, count: cart[name].count };
        })
      })
    }).then(function (res) {
      return res.json().then(function (data) {
        return { ok: res.ok, data: data };
      });
    }).then(function (result) {
      if (requestId !== availabilityRequestId) return;
      if (result.data && result.data.reason === 'blocked') {
        availabilityLoading = false;
        markDateBlocked(selectedDate);
        msg.textContent = 'This date is blocked. Please choose another date.';
        msg.className = 'booking-msg is-error';
        grid.innerHTML = '';
        updateStepUI();
        return;
      }
      if (!result.ok) throw new Error('Availability request failed');
      var data = result.data;
      if (!data || !Array.isArray(data.times)) {
        availabilityLoading = false;
        selectedTime = null;
        msg.textContent = 'Could not load times. Please try again.';
        msg.className = 'booking-msg is-error';
        updateStepUI();
        return;
      }
      availabilityLoading = false;
      renderTimes(data.times);
      scrollIntoViewIfNeeded(grid);
      if (continueToDetails && selectedTime) goTo(3);
    }).catch(function () {
      if (requestId !== availabilityRequestId) return;
      availabilityLoading = false;
      selectedTime = null;
      msg.textContent = 'Could not load times. Please try again.';
      msg.className = 'booking-msg is-error';
      updateStepUI();
    });
  }

  function renderTimes(times) {
    var grid = $('#time-grid');
    var msg = $('#time-msg');
    grid.innerHTML = '';
    var allowed = {};
    times.forEach(function (t) { allowed[t] = true; });
    if (selectedTime && !allowed[selectedTime]) selectedTime = null;

    var any = false;
    for (var m = OPEN_MINUTES; m <= CLOSE_MINUTES; m += STEP_MINUTES) {
      var label = timeLabel(m);
      var slot = document.createElement('button');
      slot.type = 'button';
      slot.className = 'time-slot';
      slot.textContent = label;
      if (allowed[label]) {
        any = true;
        slot.setAttribute('aria-pressed', String(label === selectedTime));
        if (label === selectedTime) slot.classList.add('is-selected');
        slot.addEventListener('click', function () {
          selectedTime = this.textContent;
          renderTimes(times);
          updateStepUI();
        });
      } else {
        slot.classList.add('is-disabled');
        slot.disabled = true;
        slot.setAttribute('aria-label', label + ', unavailable');
      }
      grid.appendChild(slot);
    }

    if (any) {
      msg.textContent = '';
      msg.className = 'booking-msg';
    } else if (blockedDates[selectedDate]) {
      msg.textContent = 'This date is blocked. Please choose another date.';
      msg.className = 'booking-msg is-error';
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
    if (submissionPending) return;
    var nameField = $('#field-name');
    var emailField = $('#field-email');
    var mobileField = $('#field-mobile');
    var name = nameField.value.trim();
    var email = emailField.value.trim();
    var mobile = mobileField.value.trim();
    var invalidField = null;

    [[nameField, name.length > 0 && name.length <= 100],
      [emailField, /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)],
      [mobileField, mobile.length >= 7 && mobile.length <= 20]].forEach(function (item) {
      var field = item[0];
      var valid = item[1];
      field.setAttribute('aria-invalid', String(!valid));
      if (!valid && !invalidField) invalidField = field;
    });

    if (invalidField) {
      var errors = {
        'field-name': 'Please enter your name (up to 100 characters).',
        'field-email': 'Please enter a valid email address.',
        'field-mobile': 'Please enter a mobile number between 7 and 20 characters.'
      };
      msg.textContent = errors[invalidField.id];
      msg.className = 'booking-msg is-error';
      invalidField.focus();
      return;
    }

    msg.textContent = 'Booking your slot…';
    msg.className = 'booking-msg';
    submissionPending = true;
    btn.disabled = true;
    btn.setAttribute('aria-busy', 'true');
    btn.textContent = 'Connecting to secure checkout…';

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
      submissionPending = false;
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
      btn.innerHTML = 'Pay ₱110 &amp; book <span aria-hidden="true">↗</span>';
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
      } else if (result.data && result.data.reason === 'blocked') {
        markDateBlocked(selectedDate);
        goTo(2);
        $('#time-msg').textContent = 'This date was blocked while you were booking. Please choose another date.';
        $('#time-msg').className = 'booking-msg is-error';
      } else if (result.data && result.data.reason === 'payment_failed') {
        msg.textContent = result.data.error;
        msg.className = 'booking-msg is-error';
      } else {
        msg.textContent = (result.data && result.data.error) || 'Something went wrong. Please try again.';
        msg.className = 'booking-msg is-error';
      }
    }).catch(function () {
      submissionPending = false;
      btn.disabled = false;
      btn.removeAttribute('aria-busy');
      btn.innerHTML = 'Pay ₱110 &amp; book <span aria-hidden="true">↗</span>';
      msg.textContent = 'Could not reach the server. Please try again.';
      msg.className = 'booking-msg is-error';
    });
  }

  function loadServices() {
    var msg = $('#service-load-msg');
    msg.textContent = 'Loading services…';
    msg.className = 'booking-msg';
    fetch(SERVICES_URL).then(function (res) {
      if (!res.ok) throw new Error('Service request failed');
      return res.json();
    }).then(function (data) {
      if (!data || !Array.isArray(data.services) || data.services.length === 0) {
        throw new Error('Service list is empty');
      }
      servicesData = data.services;
      msg.textContent = '';
      msg.className = 'booking-msg';
      renderServices();
    }).catch(function () {
      msg.textContent = 'We could not load the service menu. Please try again.';
      msg.className = 'booking-msg is-error';
      var retry = document.createElement('button');
      retry.type = 'button';
      retry.className = 'text-link service-retry';
      retry.textContent = 'Retry';
      retry.addEventListener('click', loadServices);
      msg.appendChild(document.createTextNode(' '));
      msg.appendChild(retry);
    });
  }

  // ---- Steps wiring ------------------------------------------------------

  function updateStepUI() {
    document.querySelectorAll('.booking-step').forEach(function (el) {
      var isActive = Number(el.dataset.step) === step;
      el.classList.toggle('is-active', isActive);
      if (isActive) el.setAttribute('aria-current', 'step');
      else el.removeAttribute('aria-current');
    });
    $('#step-1').hidden = step !== 1;
    $('#step-2').hidden = step !== 2;
    $('#step-3').hidden = step !== 3;

    var next = $('#next-btn');
    var back = $('#back-btn');
    var pay = $('#pay-btn');
    back.hidden = step === 1;
    next.hidden = step === 3;
    pay.hidden = step !== 3;
    if (step === 1) {
      next.disabled = totalServiceCount() === 0;
      next.textContent = '';
      next.appendChild(document.createTextNode('Next '));
      var arrow = document.createElement('span');
      arrow.setAttribute('aria-hidden', 'true');
      arrow.textContent = '↗';
      next.appendChild(arrow);
    } else if (step === 2) {
      var ready = Boolean(selectedDate && selectedTime && !availabilityLoading);
      next.disabled = !ready;
      next.textContent = '';
      next.appendChild(document.createTextNode('Next '));
      var arrow2 = document.createElement('span');
      arrow2.setAttribute('aria-hidden', 'true');
      arrow2.textContent = '↗';
      next.appendChild(arrow2);
    }

    var when = $('#summary-when');
    when.hidden = !(selectedDate && selectedTime);
    $('#summary-when-value').textContent = selectedDate && selectedTime
      ? formatDateLabel(selectedDate) + ' · ' + selectedTime
      : '';
    if (totalServiceCount() > 0) {
      $('#summary-quick-time').textContent = minutesToLabel(totalMinutes()) +
        (selectedDate && selectedTime
          ? ' · ' + formatDateLabel(selectedDate) + ' at ' + selectedTime
          : ' total');
    }
  }

  function formatDateLabel(date) {
    var dateAtNoon = new Date(date + 'T12:00:00+08:00');
    return new Intl.DateTimeFormat('en-PH', {
      weekday: 'short',
      month: 'short',
      day: 'numeric'
    }).format(dateAtNoon);
  }

  function goTo(newStep) {
    step = newStep;
    updateStepUI();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }

  // ---- Start ------------------------------------------------------------

  function init() {
    calendarMonth = new Date(today.getFullYear(), today.getMonth(), 1);
    loadServices();

    $('#next-btn').addEventListener('click', function () {
      if (step === 1 && totalServiceCount() > 0) {
        goTo(2);
        // Times depend on the cart, so always fetch them fresh.
        if (selectedDate) loadTimes();
        renderCalendar();
      } else if (step === 2 && selectedDate && selectedTime) {
        loadTimes(true);
      }
    });
    $('#back-btn').addEventListener('click', function () {
      goTo(step - 1);
      if (step === 2) { loadTimes(); renderCalendar(); }
    });
    $('#summary-toggle').addEventListener('click', function () {
      var summary = $('.booking-summary');
      var expanded = summary.classList.toggle('is-expanded');
      $('#summary-toggle').setAttribute('aria-expanded', String(expanded));
      $('#summary-toggle').textContent = expanded ? 'Hide' : 'Details';
    });
    $('#details-form').addEventListener('submit', function (event) {
      event.preventDefault();
      payNow();
    });
    document.querySelectorAll('#details-form input').forEach(function (field) {
      field.addEventListener('input', function () {
        field.removeAttribute('aria-invalid');
        $('#form-msg').textContent = '';
        $('#form-msg').className = 'booking-msg';
      });
    });
    renderCalendar();
    updateStepUI();
    loadBlockedDates();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
