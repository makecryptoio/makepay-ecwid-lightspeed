const { createDecipheriv } = require('node:crypto');

const ECWID_API_BASE_URL = 'https://app.ecwid.com/api/v3';

function normalizeBase64Url(value) {
  const base64 = String(value).replace(/-/g, '+').replace(/_/g, '/');
  const padding = base64.length % 4 === 0 ? '' : '='.repeat(4 - (base64.length % 4));
  return base64 + padding;
}

function decryptPaymentRequest(clientSecret, encodedData) {
  if (!clientSecret || String(clientSecret).length < 16) {
    throw new Error('ECWID_CLIENT_SECRET must be at least 16 characters.');
  }
  if (!encodedData) {
    throw new Error('Ecwid payment request is missing enc_data.');
  }

  const key = Buffer.from(String(clientSecret).slice(0, 16), 'utf8');
  const encrypted = Buffer.from(normalizeBase64Url(encodedData), 'base64');
  const iv = encrypted.subarray(0, 16);
  const tag = encrypted.subarray(encrypted.length - 16);
  const payload = encrypted.subarray(16, encrypted.length - 16);

  const decipher = createDecipheriv('aes-128-gcm', key, iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(payload), decipher.final()]).toString('utf8');
  return JSON.parse(decrypted);
}

function paymentRequestSummary(payload) {
  const order = payload.cart && payload.cart.order ? payload.cart.order : {};
  const customer = order.email || payload.email || payload.customerEmail || '';
  const total = order.total || payload.total || payload.amount || '';
  const currency = order.currency || payload.currency || payload.cart?.currency || '';

  return {
    storeId: String(payload.storeId || ''),
    token: String(payload.token || ''),
    returnUrl: String(payload.returnUrl || ''),
    transactionId: String(order.referenceTransactionId || payload.referenceTransactionId || ''),
    orderNumber: String(order.orderNumber || order.id || payload.orderNumber || ''),
    customerEmail: customer,
    amount: String(total),
    currency: String(currency),
    raw: payload,
  };
}

async function updatePaymentStatus({ storeId, token, transactionId, paymentStatus }, options = {}) {
  if (!storeId || !token || !transactionId) {
    throw new Error('storeId, token, and transactionId are required to update Ecwid payment status.');
  }

  const fetchImpl = options.fetchImpl || fetch;
  const response = await fetchImpl(
    `${options.apiBaseUrl || ECWID_API_BASE_URL}/${encodeURIComponent(storeId)}/orders/${encodeURIComponent(transactionId)}`,
    {
      method: 'PUT',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json;charset=utf-8',
        Accept: 'application/json',
      },
      body: JSON.stringify({ paymentStatus }),
    },
  );

  const text = await response.text();
  const json = text ? JSON.parse(text) : {};

  if (!response.ok) {
    const message = json && (json.message || json.error) ? json.message || json.error : 'Ecwid payment status update failed.';
    throw new Error(message);
  }

  return json;
}

function returnWithError(returnUrl, message) {
  const url = new URL(returnUrl);
  url.searchParams.set('errorMsg', message);
  return url.toString();
}

module.exports = {
  ECWID_API_BASE_URL,
  decryptPaymentRequest,
  paymentRequestSummary,
  returnWithError,
  updatePaymentStatus,
};

