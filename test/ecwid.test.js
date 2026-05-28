const assert = require('node:assert/strict');
const { createCipheriv, createHmac } = require('node:crypto');
const test = require('node:test');

const { decryptPaymentRequest, paymentRequestSummary, updatePaymentStatus } = require('../src/ecwid');
const { createMakePayPaymentLink, verifyMakePaySignature } = require('../src/makepay');

function encryptEcwidPayload(clientSecret, payload) {
  const key = Buffer.from(clientSecret.slice(0, 16), 'utf8');
  const iv = Buffer.alloc(16, 1);
  const cipher = createCipheriv('aes-128-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, encrypted, tag]).toString('base64').replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

test('decryptPaymentRequest decodes Ecwid AES-GCM payload', () => {
  const secret = '1234567890abcdef1234567890abcdef';
  const encoded = encryptEcwidPayload(secret, {
    storeId: 1003,
    token: 'store_token',
    returnUrl: 'https://store.example/return',
    cart: {
      order: {
        referenceTransactionId: 'txn_123',
        total: 42,
        currency: 'USD',
        email: 'buyer@example.com',
      },
    },
  });

  const payload = decryptPaymentRequest(secret, encoded);
  const summary = paymentRequestSummary(payload);

  assert.equal(summary.storeId, '1003');
  assert.equal(summary.transactionId, 'txn_123');
  assert.equal(summary.amount, '42');
});

test('createMakePayPaymentLink sends Ecwid metadata', async () => {
  const result = await createMakePayPaymentLink({
    storeId: '1003',
    transactionId: 'txn_123',
    orderNumber: 'A100',
    amount: '42.00',
    currency: 'USD',
    customerEmail: 'buyer@example.com',
  }, 'state_123', {
    env: {
      MAKEPAY_KEY_ID: 'mk_test',
      MAKEPAY_KEY_SECRET: 'mksec_test',
      MAKEPAY_BASE_URL: 'https://www.makecrypto.io',
      PUBLIC_BASE_URL: 'https://app.example',
    },
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://www.makecrypto.io/api/partner/v1/makepay/payment-links');
      assert.equal(options.headers['X-MakeCrypto-Key-Id'], 'mk_test');
      const body = JSON.parse(options.body);
      assert.equal(body.payload.metadata.platform, 'ecwid_lightspeed');
      assert.equal(body.payload.metadata.stateId, 'state_123');

      return {
        ok: true,
        text: async () => JSON.stringify({
          paymentLink: {
            uid: 'pay_123',
            checkoutUrl: 'https://makepay.io/payment/pay_123',
          },
        }),
      };
    },
  });

  assert.equal(result.uid, 'pay_123');
  assert.equal(result.checkoutUrl, 'https://makepay.io/payment/pay_123');
});

test('updatePaymentStatus calls Ecwid order transaction endpoint', async () => {
  const response = await updatePaymentStatus({
    storeId: '1003',
    transactionId: 'txn_123',
    token: 'store_token',
    paymentStatus: 'PAID',
  }, {
    apiBaseUrl: 'https://app.ecwid.com/api/v3',
    fetchImpl: async (url, options) => {
      assert.equal(url, 'https://app.ecwid.com/api/v3/1003/orders/txn_123');
      assert.equal(options.headers.Authorization, 'Bearer store_token');
      assert.deepEqual(JSON.parse(options.body), { paymentStatus: 'PAID' });
      return {
        ok: true,
        text: async () => '{}',
      };
    },
  });

  assert.deepEqual(response, {});
});

test('verifyMakePaySignature accepts signed webhook body', () => {
  const rawBody = '{"type":"payment.paid","metadata":{"stateId":"state_123"}}';
  const timestamp = Math.floor(Date.now() / 1000);
  const digest = createHmac('sha256', 'whsec_test').update(`${timestamp}.${rawBody}`).digest('hex');

  assert.equal(verifyMakePaySignature(rawBody, `t=${timestamp},v1=${digest}`, 'whsec_test'), true);
});

