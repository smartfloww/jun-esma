// All availability and capacity rules in one small file.
//
// Data model: a booking occupies [start, start + totalMinutes) on its
// appointment_date. The day is split into 30-minute blocks from open to
// close. A booking touches a block when its interval overlaps that block.
// A start time is allowed only when, in EVERY touched block, the number
// of overlapping appointments (including this new one) stays at
// maxParallelAppointments or below, and the day has fewer than
// maxAppointmentsPerDay active appointments.
//
// What counts: pending (inside its 10-minute hold), paid, completed.
// Not counted: failed, cancelled.

const config = require('./config');

const HOLD_STATUSES = ['pending', 'paid', 'completed'];
const ACTIVE_STATUSES = ['pending', 'paid', 'completed'];

function pad2(n) {
  return String(n).padStart(2, '0');
}

// 'HH:MM' -> minutes since midnight. Returns null when malformed.
function parseTime(text) {
  const m = /^(\d{2}):(\d{2})$/.exec(String(text || ''));
  if (!m) return null;
  return Number(m[1]) * 60 + Number(m[2]);
}

// minutes since midnight -> 'HH:MM'
function formatTime(minutes) {
  return pad2(Math.floor(minutes / 60)) + ':' + pad2(minutes % 60);
}

// All start times offered to customers: every step from open to close.
function allStartTimes() {
  const times = [];
  for (let m = config.openMinutes; m <= config.closeMinutes; m += config.stepMinutes) {
    times.push(m);
  }
  return times;
}

// The 30-minute blocks of one day, used only for the capacity check.
function dayBlocks() {
  const blocks = [];
  for (let m = config.openMinutes; m < config.closeMinutes; m += 30) {
    blocks.push(m);
  }
  return blocks;
}

// Philippines "now" as { date: 'YYYY-MM-DD', minutes: n }.
// The server keeps every date and time as Manila wall-clock strings, so
// the only place that looks at a clock is here.
function nowInManila() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: config.timezone,
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', hour12: false
  }).format(now);
  // en-CA gives 'YYYY-MM-DD, HH:MM'. Split it apart.
  const [date, time] = parts.split(', ');
  const minutes = parseTime(time);
  return { date, minutes };
}

// The weekday (0 = Sunday ... 6 = Saturday) of a date as seen in
// Manila. Using Date#getDay on an +08:00-shifted Date would answer in
// the server's local zone, so ask the formatter instead.
function manilaWeekday(date) {
  const weekday = new Intl.DateTimeFormat('en-US', {
    timeZone: config.timezone,
    weekday: 'short'
  }).format(new Date(date + 'T12:00:00+08:00')); // midday avoids any edge
  const names = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
  return names.indexOf(weekday);
}

function isValidDateKey(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return false;
  const [year, month, day] = date.split('-').map(Number);
  const parsed = new Date(Date.UTC(year, month - 1, day));
  return parsed.getUTCFullYear() === year &&
    parsed.getUTCMonth() === month - 1 &&
    parsed.getUTCDate() === day;
}

async function isDateBlocked(supabase, date) {
  const { data, error } = await supabase
    .from('blocked_dates')
    .select('blocked_date')
    .eq('blocked_date', date)
    .maybeSingle();
  if (error) throw error;
  return Boolean(data);
}

// How many appointments does one booking add to a given block?
// An interval [start, end) touches a block [b, b+30) when start < b+30
// and end > b. Same 30-minute grid the salon already works with.
function touchesBlock(startMinutes, totalMinutes, block) {
  return startMinutes < block + 30 && startMinutes + totalMinutes > block;
}

// Build the per-block counts for one day from the given bookings.
function blockCounts(bookings) {
  const counts = new Map(); // block start minutes -> number of overlapping appointments
  for (const block of dayBlocks()) {
    counts.set(block, 0);
  }
  for (const b of bookings) {
    const start = parseTime(b.start_time);
    if (start === null) continue;
    const total = b.duration_minutes;
    for (const block of dayBlocks()) {
      if (touchesBlock(start, total, block)) {
        counts.set(block, counts.get(block) + 1);
      }
    }
  }
  return counts;
}

// Find the appointments of one day that count toward capacity.
// Pending bookings inside their hold DO count (the caller filters out
// expired pendings before this, see routes).
async function loadDayBookings(supabase, date) {
  const { data, error } = await supabase
    .from('bookings')
    .select('id, start_time, duration_minutes, status, created_at')
    .eq('appointment_date', date)
    .in('status', HOLD_STATUSES);
  if (error) throw error;
  return data || [];
}

// A pending booking holds its slot only for pendingHoldMinutes.
// Pendings older than that are treated as failed: they no longer hold
// anything. (The sweep in pendingSweep.js also fails them in the
// database after one final HitPay check.)
function dropExpiredPendings(bookings, nowDate, nowMinutes) {
  const holdMs = config.pendingHoldMinutes * 60 * 1000;
  const now = Date.now();
  return bookings.filter((b) => {
    if (b.status !== 'pending') return true;
    const createdAt = Date.parse(b.created_at);
    if (Number.isNaN(createdAt)) return false;
    // created_at is stored in UTC by the database; compare in UTC too.
    return now - createdAt < holdMs;
  });
}

// Which start times are possible for a cart of this total duration on
// this date? Applies every rule: hours, Monday, end by close, past
// times, per-day count, per-block parallel limit.
async function freeStartTimes(supabase, date, totalMinutes, now) {
  if (!isValidDateKey(date)) {
    return { ok: false, reason: 'invalid date' };
  }
  if (await isDateBlocked(supabase, date)) {
    return { ok: false, reason: 'blocked' };
  }
  if (manilaWeekday(date) === config.closedWeekday) {
    return { ok: false, reason: 'closed' }; // Monday closed
  }
  if (date < now.date) {
    return { ok: false, reason: 'past' }; // past date
  }
  if (totalMinutes <= 0) return { ok: false, reason: 'empty cart' };

  let bookings = await loadDayBookings(supabase, date);
  bookings = dropExpiredPendings(bookings, now.date, now.minutes);
  if (bookings.length >= config.maxAppointmentsPerDay) {
    return { ok: true, times: [] }; // day is full
  }

  const counts = blockCounts(bookings);
  const times = [];
  for (const start of allStartTimes()) {
    if (start + totalMinutes > config.closeMinutes) continue; // must end by close
    if (date === now.date && start <= now.minutes) continue; // already passed today
    let fits = true;
    for (const block of dayBlocks()) {
      if (touchesBlock(start, totalMinutes, block)) {
        if (counts.get(block) + 1 > config.maxParallelAppointments) {
          fits = false;
          break;
        }
      }
    }
    if (fits) times.push(start);
  }
  return { ok: true, times };
}

// Full validation used at the Pay moment. Returns { ok, reason }.
async function canBook(supabase, date, startTime, totalMinutes, now) {
  const result = await freeStartTimes(supabase, date, totalMinutes, now);
  if (!result.ok) return { ok: false, reason: result.reason };
  const start = parseTime(startTime);
  if (start === null) return { ok: false, reason: 'invalid start time' };
  if (!result.times.includes(start)) {
    return { ok: false, reason: 'taken' };
  }
  return { ok: true };
}

module.exports = {
  parseTime,
  formatTime,
  allStartTimes,
  dayBlocks,
  nowInManila,
  manilaWeekday,
  isValidDateKey,
  isDateBlocked,
  freeStartTimes,
  canBook,
  ACTIVE_STATUSES
};
