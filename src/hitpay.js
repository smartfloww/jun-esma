// Server-side HitPay API client.
// Base URL, API key and webhook salt come only from environment
// variables, so switching sandbox -> production is done by changing
// HITPAY_BASE_URL (and the key/salt pair) in the environment only.
//
// Docs: https://docs.hitpayapp.com/apis/payment-request/create-request
// POST {base}/v1/payment-requests with header X-BUSINESS-API-KEY.
// GET  {base}/v1/payment-requests/{request_id} for the status check.

const env = require('./env');
const config = require('./config');

function trimBase(url) {
  return String(url || '').replace(/\/+$/, '');
}

// Create a payment request for one booking. The amount is always
// deposit + platform fee, currency always PHP.
async function createPaymentRequest(booking) {
  const amount = config.depositAmount + config.platformFee;
  const body = {
    amount: amount.toFixed(2),
    currency: 'PHP',
    name: booking.name,
    email: booking.email,
    phone: booking.mobile,
    reference_number: booking.id,
    redirect_url: `${env.baseUrl}/booking-confirmation?id=${encodeURIComponent(booking.id)}`,
    purpose: 'Salon booking deposit'
  };
  const response = await fetch(`${trimBase(env.hitpayBaseUrl)}/v1/payment-requests`, {
    method: 'POST',
    headers: {
      'X-BUSINESS-API-KEY': env.hitpayApiKey,
      'Content-Type': 'application/json',
      Accept: 'application/json'
    },
    body: JSON.stringify(body)
  });
  const data = await response.json().catch(() => null);
  if (!response.ok || !data || !data.url) {
    const message = data && data.message ? String(data.message) : `HitPay returned status ${response.status}`;
    throw new Error(message);
  }
  return data; // { id, url, status, ... }
}

// Ask HitPay once for the real status of a payment request.
// Used by the pending sweep before failing a booking.
async function getPaymentRequestStatus(paymentRequestId) {
  const response = await fetch(
    `${trimBase(env.hitpayBaseUrl)}/v1/payment-requests/${encodeURIComponent(paymentRequestId)}`,
    {
      method: 'GET',
      headers: {
        'X-BUSINESS-API-KEY': env.hitpayApiKey,
        Accept: 'application/json'
      }
    }
  );
  const data = await response.json().catch(() => null);
  if (!response.ok || !data) {
    throw new Error(`HitPay returned status ${response.status}`);
  }
  return data; // { id, status, ... }
}

// Verify the Hitpay-Signature header of a webhook request.
// HMAC-SHA256 over the RAW request body, keyed with the webhook salt,
// compared in constant time. Docs: https://docs.hitpayapp.com/apis/guide/events
const crypto = require('crypto');

function verifySignature(rawBody, signature) {
  if (!signature) return false;
  const expected = crypto
    .createHmac('sha256', env.hitpayWebhookSalt)
    .update(rawBody, 'utf8')
    .digest('hex');
  const a = Buffer.from(expected, 'utf8');
  const b = Buffer.from(String(signature), 'utf8');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}

module.exports = { createPaymentRequest, getPaymentRequestStatus, verifySignature };
