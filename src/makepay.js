const { createHmac, timingSafeEqual } = require('node:crypto');

const DEFAULT_MAKEPAY_BASE_URL = 'https://www.makecrypto.io';

function required(value, name) {
  if (!value || String(value).trim() === '') {
    throw new Error(`${name} is required.`);
  }
  return String(value).trim();
}

async function createMakePayPaymentLink(summary, stateId, options = {}) {
  const env = options.env || process.env;
  const fetchImpl = options.fetchImpl || fetch;
  const baseUrl = String(env.MAKEPAY_BASE_URL || DEFAULT_MAKEPAY_BASE_URL).replace(/\/+$/, '');
  const publicBaseUrl = required(env.PUBLIC_BASE_URL, 'PUBLIC_BASE_URL').replace(/\/+$/, '');

  const response = await fetchImpl(`${baseUrl}/api/partner/v1/makepay/payment-links`, {
    method: 'POST',
    headers: {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-MakeCrypto-Key-Id': required(env.MAKEPAY_KEY_ID, 'MAKEPAY_KEY_ID'),
      'X-MakeCrypto-Key-Secret': required(env.MAKEPAY_KEY_SECRET, 'MAKEPAY_KEY_SECRET'),
    },
    body: JSON.stringify({
      status: 'active',
      sendPaymentRequestEmail: true,
      payload: {
        title: `Ecwid order ${summary.orderNumber || summary.transactionId}`,
        description: `Payment for Ecwid order ${summary.orderNumber || summary.transactionId}`,
        amount: summary.amount,
        currency: summary.currency,
        orderId: summary.orderNumber || summary.transactionId,
        customerEmail: summary.customerEmail,
        returnUrl: `${publicBaseUrl}/ecwid/return?state=${encodeURIComponent(stateId)}&status=return`,
        successUrl: `${publicBaseUrl}/ecwid/return?state=${encodeURIComponent(stateId)}&status=paid`,
        failureUrl: `${publicBaseUrl}/ecwid/return?state=${encodeURIComponent(stateId)}&status=failed`,
        metadata: {
          platform: 'ecwid_lightspeed',
          storeId: summary.storeId,
          transactionId: summary.transactionId,
          stateId,
        },
      },
    }),
  });

  const text = await response.text();
  const json = text ? JSON.parse(text) : {};

  if (!response.ok) {
    const message = json && (json.message || json.error) ? json.message || json.error : 'MakePay request failed.';
    throw new Error(message);
  }

  const link = json.paymentLink && typeof json.paymentLink === 'object' ? json.paymentLink : json;
  return {
    uid: link.uid || link.id || '',
    checkoutUrl: link.checkoutUrl || link.publicUrl || '',
    raw: json,
  };
}

function verifyMakePaySignature(rawBody, signatureHeader, secret, toleranceSeconds = 300) {
  if (!rawBody || !signatureHeader || !secret) {
    return false;
  }

  const parts = Object.fromEntries(
    String(signatureHeader).split(',').map((part) => {
      const [key, value] = part.trim().split('=');
      return [key, value];
    }),
  );

  if (!parts.t || !parts.v1 || !/^[a-f0-9]+$/i.test(parts.v1)) {
    return false;
  }

  const timestamp = Number(parts.t);
  if (!Number.isFinite(timestamp) || timestamp <= 0) {
    return false;
  }

  if (toleranceSeconds > 0 && Math.abs(Math.floor(Date.now() / 1000) - timestamp) > toleranceSeconds) {
    return false;
  }

  const expected = createHmac('sha256', secret).update(`${parts.t}.${rawBody}`).digest('hex');
  const expectedBuffer = Buffer.from(expected, 'hex');
  const actualBuffer = Buffer.from(parts.v1, 'hex');
  return expectedBuffer.length === actualBuffer.length && timingSafeEqual(expectedBuffer, actualBuffer);
}

function extractStateId(event) {
  const data = event && event.data && typeof event.data === 'object' ? event.data : {};
  const paymentLink = event && event.paymentLink && typeof event.paymentLink === 'object' ? event.paymentLink : {};
  const nested = data.paymentLink && typeof data.paymentLink === 'object' ? data.paymentLink : {};
  const metadata = event.metadata || data.metadata || paymentLink.metadata || nested.metadata || {};
  return typeof metadata.stateId === 'string' ? metadata.stateId : '';
}

function isPaidEvent(event) {
  const values = [
    event && event.type,
    event && event.status,
    event && event.event && event.event.type,
    event && event.paymentLink && event.paymentLink.status,
    event && event.data && event.data.status,
    event && event.data && event.data.paymentStatus,
  ].filter(Boolean).map((value) => String(value).toLowerCase());

  return values.some((value) => (
    ['paid', 'completed', 'complete', 'succeeded', 'payment_paid'].includes(value)
    || value.includes('payment.paid')
  ));
}

module.exports = {
  DEFAULT_MAKEPAY_BASE_URL,
  createMakePayPaymentLink,
  extractStateId,
  isPaidEvent,
  verifyMakePaySignature,
};

