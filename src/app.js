const { createServer } = require('node:http');
const { decryptPaymentRequest, paymentRequestSummary, returnWithError, updatePaymentStatus } = require('./ecwid');
const { createMakePayPaymentLink, extractStateId, isPaidEvent, verifyMakePaySignature } = require('./makepay');
const { createStateStore } = require('./state-store');

const port = Number(process.env.PORT || 8788);
const store = createStateStore();

function send(response, status, body, headers = {}) {
  response.writeHead(status, headers);
  response.end(body);
}

function sendJson(response, status, body) {
  send(response, status, JSON.stringify(body), { 'Content-Type': 'application/json' });
}

function redirect(response, location) {
  response.writeHead(302, { Location: location });
  response.end();
}

async function readBody(request) {
  const chunks = [];
  for await (const chunk of request) {
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString('utf8');
}

function parseFormOrJson(rawBody, contentType = '') {
  if (contentType.includes('application/json')) {
    return JSON.parse(rawBody || '{}');
  }
  return Object.fromEntries(new URLSearchParams(rawBody));
}

async function completeEcwidState(record, paymentStatus, options = {}) {
  await updatePaymentStatus({
    storeId: record.summary.storeId,
    token: record.summary.token,
    transactionId: record.summary.transactionId,
    paymentStatus,
  }, options);
}

async function handlePayment(request, response) {
  try {
    const rawBody = await readBody(request);
    const fields = parseFormOrJson(rawBody, request.headers['content-type'] || '');
    const encodedData = fields.enc_data || fields.data;
    const payload = decryptPaymentRequest(process.env.ECWID_CLIENT_SECRET, encodedData);
    const summary = paymentRequestSummary(payload);
    const stateId = store.create(summary);
    const paymentLink = await createMakePayPaymentLink(summary, stateId);
    store.attachPaymentLink(stateId, paymentLink.uid);

    if (!paymentLink.checkoutUrl) {
      throw new Error('MakePay did not return a checkout URL.');
    }

    redirect(response, paymentLink.checkoutUrl);
  } catch (error) {
    send(response, 500, `MakePay payment initialization failed: ${error.message}`, {
      'Content-Type': 'text/plain; charset=utf-8',
    });
  }
}

async function handleReturn(request, response) {
  const url = new URL(request.url, 'http://localhost');
  const stateId = url.searchParams.get('state') || '';
  const status = url.searchParams.get('status') || '';
  const record = store.get(stateId);

  if (!record) {
    send(response, 404, 'Unknown payment state.', { 'Content-Type': 'text/plain; charset=utf-8' });
    return;
  }

  try {
    if (['paid', 'return', 'success'].includes(status)) {
      await completeEcwidState(record, 'PAID');
      redirect(response, record.summary.returnUrl);
      return;
    }

    await completeEcwidState(record, 'INCOMPLETE');
    redirect(response, returnWithError(record.summary.returnUrl, 'Payment was not completed.'));
  } catch (error) {
    redirect(response, returnWithError(record.summary.returnUrl, error.message));
  }
}

async function handleMakePayWebhook(request, response) {
  const rawBody = await readBody(request);
  const valid = verifyMakePaySignature(
    rawBody,
    request.headers['x-makepay-signature'],
    process.env.MAKEPAY_WEBHOOK_SECRET || '',
  );

  if (!valid) {
    sendJson(response, 401, { error: 'Invalid MakePay signature.' });
    return;
  }

  const event = JSON.parse(rawBody);
  const stateId = extractStateId(event);
  const record = stateId ? store.get(stateId) : undefined;

  if (!record) {
    sendJson(response, 200, { ok: true, ignored: true });
    return;
  }

  if (isPaidEvent(event)) {
    await completeEcwidState(record, 'PAID');
  }

  sendJson(response, 200, { ok: true });
}

async function handleRequest(request, response) {
  const url = new URL(request.url, 'http://localhost');

  if (request.method === 'GET' && url.pathname === '/healthz') {
    sendJson(response, 200, { ok: true });
    return;
  }

  if (request.method === 'POST' && url.pathname === '/ecwid/payment') {
    await handlePayment(request, response);
    return;
  }

  if (request.method === 'GET' && url.pathname === '/ecwid/return') {
    await handleReturn(request, response);
    return;
  }

  if (request.method === 'POST' && url.pathname === '/webhooks/makepay') {
    await handleMakePayWebhook(request, response);
    return;
  }

  sendJson(response, 404, { error: 'Not found' });
}

if (require.main === module) {
  createServer((request, response) => {
    handleRequest(request, response).catch((error) => {
      sendJson(response, 500, { error: error.message });
    });
  }).listen(port, () => {
    console.log(`MakePay Ecwid/Lightspeed app listening on http://localhost:${port}`);
  });
}

module.exports = {
  handleRequest,
  store,
};

