// Jun Esma Salon server.
// Serves the existing static website unchanged, plus the booking flow,
// the HitPay webhook and the private admin page. Node.js + Express only.

require('dotenv').config();

const express = require('express');
const path = require('path');
const env = require('./env');
const routes = require('./routes');
const webhook = require('./webhook');
const adminRoutes = require('./adminRoutes');
const { startSweep } = require('./pendingSweep');

const app = express();
const PORT = env.port;

// Parse JSON bodies for the API routes. The webhook route reads its own
// raw body, so it is mounted before this middleware applies there.
app.use('/hitpay-webhook', webhook);

app.use(express.json());
app.use('/', routes);
app.use('/', adminRoutes);

// Clean URLs for the new pages, registered BEFORE express.static so the
// static directory redirect cannot shadow them.
app.get('/book', (req, res) => res.sendFile(path.join(__dirname, '..', 'public', 'book.html')));
app.get('/admin', (req, res) => res.redirect(302, '/admin/bookings'));
app.get(['/admin/bookings', '/admin/revenue', '/admin/blocked-dates'], (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'admin', 'index.html'));
});
app.get('/visit', (req, res) => res.redirect(301, '/about.html'));
app.get('/booking-confirmation', (req, res) => {
  res.sendFile(path.join(__dirname, '..', 'public', 'booking-confirmation.html'));
});

// The website: exactly the files from the upload, served from public/.
app.use(express.static(path.join(__dirname, '..', 'public')));

// Old visit.html no longer exists: send visitors to About us.
app.use((req, res, next) => {
  if (req.path === '/visit.html') return res.redirect(301, '/about.html');
  next();
});

app.use((err, req, res, next) => { // eslint-disable-line no-unused-vars
  console.error('server error:', err.message);
  if (res.headersSent) return next(err);
  res.status(500).json({ error: 'Something went wrong. Please try again.' });
});

// The pending-booking sweep: about once a minute, expire holds.
startSweep();

const server = app.listen(PORT, () => {
  console.log(`Jun Esma Salon listening on port ${server.port || PORT}`);
});

module.exports = server;
