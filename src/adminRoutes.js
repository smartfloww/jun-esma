// Admin API. The browser calls these with the Supabase session token
// of the logged-in user. The server verifies the token itself with the
// service client before doing anything: the admin pages never rely on
// the browser's own idea of "logged in".
//
// No signup exists anywhere. The owner creates admin users manually in
// the Supabase dashboard (Authentication -> create user).

const express = require('express');
const supabase = require('./supabase');
const env = require('./env');
const config = require('./config');
const availability = require('./availability');

const router = express.Router();

// Turn the browser's access token into a verified Supabase user, or null.
async function adminFromRequest(req) {
  const header = req.get('Authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7) : null;
  if (!token) return null;
  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data || !data.user) return null;
  return data.user;
}

function requireAdmin(handler) {
  return async (req, res) => {
    const user = await adminFromRequest(req);
    if (!user) {
      return res.status(401).json({ error: 'Please log in.' });
    }
    req.adminUser = user;
    return handler(req, res);
  };
}

// ---- Blocked dates ------------------------------------------------------

router.get('/api/admin/blocked-dates', requireAdmin(async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('blocked_dates')
      .select('blocked_date, reason, created_at, created_by')
      .order('blocked_date', { ascending: true });
    if (error) throw error;
    res.json({ blockedDates: data || [] });
  } catch (err) {
    console.error('admin blocked dates error:', err.message);
    res.status(500).json({ error: 'Could not load blocked dates.' });
  }
}));

router.post('/api/admin/blocked-dates', requireAdmin(async (req, res) => {
  try {
    const { blocked_date: blockedDate, reason: submittedReason } = req.body || {};
    if (!availability.isValidDateKey(blockedDate)) {
      return res.status(400).json({ error: 'Choose a valid calendar date.' });
    }
    if (submittedReason != null && typeof submittedReason !== 'string') {
      return res.status(400).json({ error: 'Reason must be text.' });
    }
    const reason = String(submittedReason || '').trim();
    if (reason.length > 200) {
      return res.status(400).json({ error: 'Reason must be 200 characters or fewer.' });
    }
    const { data, error } = await supabase
      .from('blocked_dates')
      .insert({
        blocked_date: blockedDate,
        reason: reason || null,
        created_by: req.adminUser.id
      })
      .select('blocked_date, reason, created_at, created_by')
      .single();
    if (error) {
      if (error.code === '23505') {
        return res.status(409).json({ error: 'That date is already blocked.', reason: 'duplicate' });
      }
      throw error;
    }
    res.status(201).json({ blockedDate: data });
  } catch (err) {
    console.error('admin add blocked date error:', err.message);
    res.status(500).json({ error: 'Could not block that date.' });
  }
}));

router.delete('/api/admin/blocked-dates/:date', requireAdmin(async (req, res) => {
  try {
    const blockedDate = req.params.date;
    if (!availability.isValidDateKey(blockedDate)) {
      return res.status(400).json({ error: 'Choose a valid calendar date.' });
    }
    const { data, error } = await supabase
      .from('blocked_dates')
      .delete()
      .eq('blocked_date', blockedDate)
      .select('blocked_date')
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'That blocked date was not found.' });
    res.json({ blockedDate: data.blocked_date });
  } catch (err) {
    console.error('admin remove blocked date error:', err.message);
    res.status(500).json({ error: 'Could not remove that blocked date.' });
  }
}));

// ---- Bookings tab -------------------------------------------------------

// GET /api/admin/bookings?status=pending|paid|completed&start=YYYY-MM-DD&end=YYYY-MM-DD
// The date range uses appointment_date keys in the salon's local calendar.
router.get('/api/admin/bookings', requireAdmin(async (req, res) => {
  try {
    const status = String(req.query.status || 'pending');
    if (!['pending', 'paid', 'completed'].includes(status)) {
      return res.status(400).json({ error: 'invalid status view' });
    }
    const legacyDate = String(req.query.date || '');
    const start = String(req.query.start || legacyDate);
    let end = String(req.query.end || '');
    const isDateKey = (value) => {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
      const [year, month, day] = value.split('-').map(Number);
      const parsed = new Date(Date.UTC(year, month - 1, day));
      return parsed.getUTCFullYear() === year &&
        parsed.getUTCMonth() === month - 1 &&
        parsed.getUTCDate() === day;
    };
    if (legacyDate && !req.query.end && isDateKey(legacyDate)) {
      const [year, month, day] = legacyDate.split('-').map(Number);
      const nextDay = new Date(Date.UTC(year, month - 1, day + 1));
      end = nextDay.getUTCFullYear() + '-' +
        String(nextDay.getUTCMonth() + 1).padStart(2, '0') + '-' +
        String(nextDay.getUTCDate()).padStart(2, '0');
    }
    if ((req.query.start || req.query.end || legacyDate) &&
        (!isDateKey(start) || !isDateKey(end) || end <= start)) {
      return res.status(400).json({ error: 'invalid date range' });
    }

    let query = supabase
      .from('bookings')
      .select('id, name, appointment_date, start_time, services, total_price, status')
      .in('status', ['pending', 'paid', 'completed']);
    if (start && end) {
      query = query.gte('appointment_date', start).lt('appointment_date', end);
    }
    const { data, error } = await query.order('appointment_date', { ascending: true })
      .order('start_time', { ascending: true });
    if (error) throw error;

    const statusCounts = { paid: 0, pending: 0, completed: 0 };
    if (start && end) {
      for (const booking of data || []) statusCounts[booking.status] += 1;
    }
    const bookings = (data || []).filter((booking) => booking.status === status);

    const dayCount = start && end &&
      new Date(end + 'T00:00:00Z').getTime() - new Date(start + 'T00:00:00Z').getTime() === 86400000
      ? Object.values(statusCounts).reduce((sum, count) => sum + count, 0)
      : null;
    res.json({ bookings, dayCount, statusCounts });
  } catch (err) {
    console.error('admin bookings error:', err.message);
    res.status(500).json({ error: 'Could not load bookings.' });
  }
}));

// POST /api/admin/bookings/:id/cancel   -> status "cancelled", slot freed.
router.post('/api/admin/bookings/:id/cancel', requireAdmin(async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('bookings')
      .update({ status: 'cancelled', updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .select('id, status')
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(404).json({ error: 'Booking not found.' });
    res.json({ booking: data });
  } catch (err) {
    console.error('admin cancel error:', err.message);
    res.status(500).json({ error: 'Could not cancel the booking.' });
  }
}));

// POST /api/admin/bookings/:id/complete -> only a paid booking becomes completed.
router.post('/api/admin/bookings/:id/complete', requireAdmin(async (req, res) => {
  try {
    const { data, error } = await supabase
      .from('bookings')
      .update({ status: 'completed', updated_at: new Date().toISOString() })
      .eq('id', req.params.id)
      .eq('status', 'paid') // only paid -> completed
      .select('id, status')
      .maybeSingle();
    if (error) throw error;
    if (!data) return res.status(409).json({ error: 'Only a paid booking can be marked completed.' });
    res.json({ booking: data });
  } catch (err) {
    console.error('admin complete error:', err.message);
    res.status(500).json({ error: 'Could not complete the booking.' });
  }
}));

// ---- Revenue tab --------------------------------------------------------

// GET /api/admin/revenue?scope=day|week|month&start=YYYY-MM-DD
// Returns status counts for all bookings and revenue totals for paid
// and completed bookings in the selected calendar period.
router.get('/api/admin/revenue', requireAdmin(async (req, res) => {
  try {
    const scope = String(req.query.scope || 'day');
    if (!['day', 'week', 'month'].includes(scope)) {
      return res.status(400).json({ error: 'invalid scope' });
    }
    const start = String(req.query.start || '');
    if (!/^\d{4}-\d{2}-\d{2}$/.test(start)) {
      return res.status(400).json({ error: 'invalid start date' });
    }

    const parts = start.split('-').map(Number);
    const chosenDate = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
    if (chosenDate.getUTCFullYear() !== parts[0] ||
        chosenDate.getUTCMonth() !== parts[1] - 1 ||
        chosenDate.getUTCDate() !== parts[2]) {
      return res.status(400).json({ error: 'invalid start date' });
    }

    const periodStart = scope === 'month'
      ? new Date(Date.UTC(parts[0], parts[1] - 1, 1))
      : scope === 'week'
        ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] - ((chosenDate.getUTCDay() + 6) % 7)))
        : chosenDate;
    const endDay = scope === 'day'
      ? new Date(Date.UTC(parts[0], parts[1] - 1, parts[2] + 1))
      : scope === 'week'
        ? new Date(Date.UTC(
          periodStart.getUTCFullYear(),
          periodStart.getUTCMonth(),
          periodStart.getUTCDate() + 7
        ))
        : new Date(Date.UTC(parts[0], parts[1], 1));
    const fmt = (d) => d.getUTCFullYear() + '-' +
      String(d.getUTCMonth() + 1).padStart(2, '0') + '-' +
      String(d.getUTCDate()).padStart(2, '0');
    const periodStartKey = fmt(periodStart);
    const end = fmt(endDay); // exclusive upper bound
    const { data, error } = await supabase
      .from('bookings')
      .select('id, appointment_date, status, total_price, deposit_amount, platform_fee')
      .gte('appointment_date', periodStartKey)
      .lt('appointment_date', end)
      .in('status', ['pending', 'paid', 'completed', 'failed', 'cancelled']);
    if (error) throw error;

    const rows = data || [];
    const revenueRows = rows.filter((row) => row.status === 'paid' || row.status === 'completed');
    let onlineCollected = 0;
    let servicesValue = 0;
    let remainingAtSalon = 0;
    let completedCount = 0;
    let cancelledCount = 0;
    const statusCounts = { pending: 0, paid: 0, completed: 0, failed: 0, cancelled: 0 };
    for (const row of rows) {
      statusCounts[row.status] += 1;
      if (row.status === 'completed') completedCount += 1;
      if (row.status === 'cancelled') cancelledCount += 1;
    }
    for (const row of revenueRows) {
      const totalPrice = Number(row.total_price) || 0;
      const deposit = Number(row.deposit_amount) || 0;
      onlineCollected += deposit + (Number(row.platform_fee) || 0);
      servicesValue += totalPrice;
      remainingAtSalon += totalPrice - deposit;
    }

    const dailyBookings = new Map();
    for (const row of rows) {
      let day = dailyBookings.get(row.appointment_date);
      if (!day) {
        day = { date: row.appointment_date, total: 0, completed: 0, cancelled: 0, other: 0 };
        dailyBookings.set(row.appointment_date, day);
      }
      day.total += 1;
      if (row.status === 'completed') day.completed += 1;
      else if (row.status === 'cancelled') day.cancelled += 1;
      else day.other += 1;
    }
    const bookingTrend = [];
    for (let cursor = periodStart.getTime(); cursor < endDay.getTime(); cursor += 86400000) {
      const key = fmt(new Date(cursor));
      bookingTrend.push(dailyBookings.get(key) || {
        date: key, total: 0, completed: 0, cancelled: 0, other: 0
      });
    }

    res.json({
      scope,
      start: periodStartKey,
      end,
      bookingsCount: rows.length,
      completedCount,
      cancelledCount,
      statusCounts,
      onlineCollected,
      servicesValue,
      remainingAtSalon,
      bookingTrend
    });
  } catch (err) {
    console.error('admin revenue error:', err.message);
    res.status(500).json({ error: 'Could not load revenue.' });
  }
}));

// ---- Keys for the admin browser page -------------------------------------
// The anon key and project URL are the ONLY values meant for the
// browser: with RLS in place the anon key can do nothing but log in
// (Supabase Auth) and read what the policies allow. The service key and
// every HitPay secret never appear in any browser response.
router.get('/api/public-config', (req, res) => {
  if (!env.supabaseAnonKey) {
    return res.status(500).json({ error: 'SUPABASE_ANON_KEY is not set.' });
  }
  res.json({ supabaseUrl: env.supabaseUrl, anonKey: env.supabaseAnonKey });
});

// Extra admin numbers for the logged-in admin page.
router.get('/api/admin/config', requireAdmin(async (req, res) => {
  res.json({
    depositAmount: config.depositAmount,
    platformFee: config.platformFee
  });
}));

module.exports = router;
