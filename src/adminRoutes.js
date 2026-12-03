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

// ---- Bookings tab -------------------------------------------------------

// GET /api/admin/bookings?status=pending|paid|completed&date=YYYY-MM-DD
// Shows bookings of one status, with a date filter, plus the count of
// bookings on that date (all active statuses counted).
router.get('/api/admin/bookings', requireAdmin(async (req, res) => {
  try {
    const status = String(req.query.status || 'pending');
    if (!['pending', 'paid', 'completed'].includes(status)) {
      return res.status(400).json({ error: 'invalid status view' });
    }
    const date = String(req.query.date || '');

    let query = supabase
      .from('bookings')
      .select('*')
      .eq('status', status);
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      query = query.eq('appointment_date', date);
    }
    const { data, error } = await query.order('appointment_date', { ascending: true })
      .order('start_time', { ascending: true });
    if (error) throw error;

    // Count of bookings for the chosen date, all counting statuses.
    let dayCount = null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(date)) {
      const { count, error: countError } = await supabase
        .from('bookings')
        .select('id', { count: 'exact', head: true })
        .eq('appointment_date', date)
        .in('status', ['pending', 'paid', 'completed']);
      if (countError) throw countError;
      dayCount = count;
    }

    res.json({ bookings: data || [], dayCount });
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
    const statusCounts = { pending: 0, paid: 0, completed: 0, failed: 0, cancelled: 0 };
    for (const row of rows) {
      statusCounts[row.status] += 1;
      if (row.status === 'completed') completedCount += 1;
    }
    for (const row of revenueRows) {
      const totalPrice = Number(row.total_price) || 0;
      const deposit = Number(row.deposit_amount) || 0;
      onlineCollected += deposit + (Number(row.platform_fee) || 0);
      servicesValue += totalPrice;
      remainingAtSalon += totalPrice - deposit;
    }

    const dailyTotals = new Map();
    for (const row of revenueRows) {
      dailyTotals.set(
        row.appointment_date,
        (dailyTotals.get(row.appointment_date) || 0) + (Number(row.total_price) || 0)
      );
    }
    const buckets = [];
    for (let cursor = periodStart.getTime(); cursor < endDay.getTime(); cursor += 86400000) {
      const key = fmt(new Date(cursor));
      buckets.push({ label: key, value: dailyTotals.get(key) || 0 });
    }

    res.json({
      scope,
      start: periodStartKey,
      end,
      bookingsCount: rows.length,
      completedCount,
      statusCounts,
      onlineCollected,
      servicesValue,
      remainingAtSalon,
      graph: buckets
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
