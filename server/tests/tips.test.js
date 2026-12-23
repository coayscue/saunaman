// Post-session tips with fake models, Stripe and email: no database, charge or email.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

function mock(path, exports) { require.cache[require.resolve(path)] = { id: require.resolve(path), filename: require.resolve(path), loaded: true, exports }; }
let requests, events, intents, created, updates, refunds, cancels, sent, ownerNotices, reviews, reviewNotices;
const empty = v => v === null || v === undefined;
function matches(doc, query) {
  return Object.entries(query).every(([key, cond]) => {
    if (key === 'tipTokens.hash') return (doc.tipTokens || []).some(t => t.hash === cond);
    const value = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && '$in' in cond) return cond.$in.some(v => (empty(v) ? empty(value) : v === value));
    if (cond === null) return empty(value);
    return value === cond;
  });
}
const doc = r => r && Object.assign(r, { toObject() { const { toObject, ...plain } = this; return { ...plain }; } });
mock('../models/BookingRequest', {
  findById: async id => doc(requests.find(r => r._id === id) || null),
  findOne: async q => doc(requests.find(r => matches(r, q)) || null),
  updateOne: async (q, update) => {
    const r = requests.find(d => matches(d, q));
    if (r && update.$push) for (const [k, v] of Object.entries(update.$push)) r[k] = [...(r[k] || []), ...v.$each].slice(v.$slice);
  },
  findOneAndUpdate: async (q, update) => {
    const r = requests.find(d => matches(d, q));
    if (!r) return null;
    Object.assign(r, update.$set || {});
    for (const k of Object.keys(update.$unset || {})) delete r[k];
    return doc(r);
  },
});
mock('../models/SessionReview', {
  create: async data => { if (reviews.some(r => r.bookingRequestId === data.bookingRequestId)) { const e = new Error('dup'); e.code = 11000; throw e; } const r = { _id: `rev-${reviews.length + 1}`, approved: false, createdAt: new Date(), ...data }; reviews.push(r); return r; },
  exists: async q => reviews.some(r => r.bookingRequestId === q.bookingRequestId),
});
mock('../models/Event', { findById: async id => events.find(e => e._id === id) || null });
mock('../utils/stripe', { stripe: {
  paymentIntents: {
    create: async (params, opts) => { const intent = { id: `pi_tip_${intents.size + 1}`, client_secret: `secret_${intents.size + 1}`, status: 'requires_payment_method', ...params }; intents.set(intent.id, intent); created.push({ params, opts }); return intent; },
    retrieve: async id => ({ ...intents.get(id) }),
    update: async (id, params) => { Object.assign(intents.get(id), params); updates.push({ id, ...params }); return { ...intents.get(id) }; },
    cancel: async id => { cancels.push(id); intents.get(id).status = 'canceled'; },
  },
  refunds: { create: async params => { refunds.push(params.payment_intent); } },
  webhooks: { constructEvent: body => JSON.parse(body) },
} });
mock('../utils/tipEmail', {
  sendTipLink: async (request, url) => { sent.push({ to: request.customer.email, url }); },
  notifyTipPaid: async request => { ownerNotices.push({ id: request._id, tipCents: request.tipCents }); },
  notifyReview: async review => { reviewNotices.push({ rating: review.rating, text: review.text }); },
  tipLinkHtml: url => `<a href="${url}">tip</a>`,
});
mock('../utils/bookingRequests', { processRequest: async () => {}, intentFor: async () => ({}), acquire: async () => {}, localConflict: async () => false });

const tips = require('../utils/tips');
const tipsRouter = require('../routes/tips');
const bookingRouter = require('../routes/bookingRequests')((req, res, next) => next());

const HOUR = 3600000;
const now = new Date();
function booking(overrides = {}) {
  return {
    _id: 'req-1', status: 'confirmed', customer: { name: 'Dana Reyes', email: 'dana@example.com', phone: '5551234567' },
    start: new Date(+now - 4 * HOUR), end: new Date(+now - 2 * HOUR), duration: 2, tentCount: 1,
    location: { name: 'Ocean Beach', address: 'Ocean Beach, San Francisco, CA 94122' },
    sessionAmountCents: 50000, amountCents: 50000, tipCents: 0, ...overrides,
  };
}
beforeEach(() => {
  requests = [booking()]; events = [{ _id: 'req-1', date: new Date(+now - 4 * HOUR), duration: 120, location: requests[0].location }];
  intents = new Map(); created = []; updates = []; refunds = []; cancels = []; sent = []; ownerNotices = []; reviews = []; reviewNotices = [];
  delete process.env.GOOGLE_REVIEW_URL;
  process.env.APP_URL = 'https://saunaman-sf.com';
});

function route(router, method, path) {
  return router.stack.find(layer => layer.route?.path === path && layer.route.methods[method]).route.stack.at(-1).handle;
}
async function call(router, method, path, { params = {}, body = {} } = {}) {
  const res = { statusCode: 200, headers: {}, set(k, v) { this.headers[k] = v; return this; }, status(code) { this.statusCode = code; return this; }, json(data) { this.body = data; return this; }, send(data) { this.body = data; return this; } };
  await route(router, method, path)({ params, body, headers: {} }, res);
  return res;
}
const tokenFrom = url => url.split('/tip/')[1];
async function sendLink() {
  const res = await call(bookingRouter, 'post', '/:id/complete', { params: { id: 'req-1' } });
  assert.equal(res.statusCode, 200, JSON.stringify(res.body));
  return tokenFrom(sent.at(-1).url);
}
async function pay(token, body) {
  const intent = await call(tipsRouter, 'post', '/:token/intent', { params: { token }, body });
  assert.equal(intent.statusCode, 200, JSON.stringify(intent.body));
  const id = [...intents.values()].find(i => i.client_secret === intent.body.clientSecret).id;
  intents.get(id).status = 'succeeded';
  return { id, confirm: await call(tipsRouter, 'post', '/:token/confirm', { params: { token }, body: { paymentIntentId: id } }) };
}

test('admin marks an ended, approved booking complete and emails an unguessable 30-day tip link', async () => {
  const token = await sendLink();
  assert.match(sent[0].url, /^https:\/\/saunaman-sf\.com\/tip\/[A-Za-z0-9_-]{43}$/);
  assert.equal(sent[0].to, 'dana@example.com');
  const r = requests[0];
  assert.ok(r.completedAt); assert.ok(r.tipLinkSentAt);
  assert.equal(r.tipTokens.length, 1);
  assert.notEqual(r.tipTokens[0].hash, token, 'only a hash of the token is stored');
  assert.equal(r.tipTokens[0].hash, tips.hashToken(token));
  assert.ok(Math.abs(+r.tipTokens[0].expiresAt - (Date.now() + tips.TOKEN_TTL_MS)) < 60000);
  const res = await call(bookingRouter, 'post', '/:id/complete', { params: { id: 'req-1' } });
  assert.equal(res.body.tipTokens, undefined, 'token hashes never reach the admin browser');
  assert.equal(res.body.tipLinkActive, true);
});

test('only an approved, finished, active and untipped booking can be marked complete', async () => {
  const cases = [
    [() => { requests[0].status = 'pending'; }, /approved/],
    [() => { events[0].date = new Date(+now - HOUR); }, /not ended/], // moved later by the admin: ends in an hour
    [() => { events[0].cancellationState = 'cancelled'; }, /cancelled/],
    [() => { requests[0].tipCents = 7500; }, /already been tipped/], // older booking tipped at checkout
  ];
  for (const [arrange, pattern] of cases) {
    requests = [booking()]; events = [{ _id: 'req-1', date: new Date(+now - 4 * HOUR), duration: 120 }];
    arrange();
    const res = await call(bookingRouter, 'post', '/:id/complete', { params: { id: 'req-1' } });
    assert.equal(res.statusCode, 409); assert.match(res.body.error, pattern);
  }
  assert.equal(sent.length, 0);
  assert.equal((await call(bookingRouter, 'post', '/:id/complete', { params: { id: 'nope' } })).statusCode, 404);
});

test('tip page shows the session and the 18/20/25% options of the session subtotal, 20% by default', async () => {
  const token = await sendLink();
  const res = await call(tipsRouter, 'get', '/:token', { params: { token } });
  assert.equal(res.statusCode, 200);
  assert.equal(res.body.firstName, 'Dana');
  assert.equal(res.body.session.packageName, '1 Tent');
  assert.equal(res.body.session.location.name, 'Ocean Beach');
  assert.deepEqual(res.body.options, [{ percent: 18, cents: 9000 }, { percent: 20, cents: 10000 }, { percent: 25, cents: 12500 }]);
  assert.equal(res.body.defaultPercent, 20);
  assert.equal(res.body.reviewed, false);
  assert.equal(res.body.sessionAmountCents, 50000);
  assert.equal(res.body.tipped, false);
  assert.equal(res.body.customer, undefined); assert.equal(res.body.tipTokens, undefined);
});

test('unknown, malformed and expired links are refused', async () => {
  assert.equal((await call(tipsRouter, 'get', '/:token', { params: { token: 'abc' } })).statusCode, 404);
  assert.equal((await call(tipsRouter, 'get', '/:token', { params: { token: 'A'.repeat(43) } })).statusCode, 404);
  const token = await sendLink();
  requests[0].tipTokens[0].expiresAt = new Date(Date.now() - 1);
  const expired = await call(tipsRouter, 'get', '/:token', { params: { token } });
  assert.equal(expired.statusCode, 410); assert.match(expired.body.error, /expired/);
  assert.equal((await call(tipsRouter, 'post', '/:token/intent', { params: { token }, body: { percent: 18 } })).statusCode, 410);
});

test('a percent tip creates an automatically captured PaymentIntent and records the tip once', async () => {
  const token = await sendLink();
  const { id, confirm } = await pay(token, { percent: 18 });
  const params = created[0].params;
  assert.equal(params.amount, 9000); assert.equal(params.currency, 'usd');
  assert.equal(params.capture_method, undefined, 'automatic capture (Stripe default)');
  assert.deepEqual(params.metadata, { bookingRequestId: 'req-1', kind: 'tip' });
  assert.equal(confirm.statusCode, 200);
  assert.deepEqual({ tipped: confirm.body.tipped, tipCents: confirm.body.tipCents }, { tipped: true, tipCents: 9000 });
  const r = requests[0];
  assert.equal(r.tipCents, 9000); assert.ok(r.tipPaidAt); assert.equal(r.tipPaymentIntentId, id);
  assert.equal(r.amountCents, 50000, 'the session authorization is unchanged');
  assert.deepEqual(ownerNotices, [{ id: 'req-1', tipCents: 9000 }]);
  // Confirming again, or the webhook arriving afterwards, changes nothing.
  assert.equal((await call(tipsRouter, 'post', '/:token/confirm', { params: { token }, body: { paymentIntentId: id } })).statusCode, 200);
  await tips.recordTip(intents.get(id));
  assert.equal(ownerNotices.length, 1); assert.equal(refunds.length, 0);
  // The page now shows the thank-you, and a second tip is refused.
  const view = await call(tipsRouter, 'get', '/:token', { params: { token } });
  assert.equal(view.body.tipped, true); assert.equal(view.body.tipCents, 9000);
  const again = await call(tipsRouter, 'post', '/:token/intent', { params: { token }, body: { percent: 20 } });
  assert.equal(again.statusCode, 409);
  const resend = await call(bookingRouter, 'post', '/:id/complete', { params: { id: 'req-1' } });
  assert.equal(resend.statusCode, 409);
});

test('custom amounts are validated; changing the amount re-prices the same open PaymentIntent', async () => {
  const token = await sendLink();
  for (const body of [{ customCents: 50 }, { customCents: 50001 }, { customCents: 12.5 }, { percent: 15 }, {}]) {
    const res = await call(tipsRouter, 'post', '/:token/intent', { params: { token }, body });
    assert.equal(res.statusCode, 400, JSON.stringify(body));
  }
  const first = await call(tipsRouter, 'post', '/:token/intent', { params: { token }, body: { percent: 18 } });
  const second = await call(tipsRouter, 'post', '/:token/intent', { params: { token }, body: { customCents: 4000 } });
  assert.equal(first.body.clientSecret, second.body.clientSecret);
  assert.equal(created.length, 1);
  assert.deepEqual(updates, [{ id: 'pi_tip_1', amount: 4000 }]);
  assert.equal(second.body.amountCents, 4000);
});

test('confirm refuses a payment that is not this booking\'s, or not yet succeeded', async () => {
  const token = await sendLink();
  const intent = await call(tipsRouter, 'post', '/:token/intent', { params: { token }, body: { percent: 18 } });
  assert.equal(intent.statusCode, 200);
  assert.equal((await call(tipsRouter, 'post', '/:token/confirm', { params: { token }, body: { paymentIntentId: 'pi_other' } })).statusCode, 409);
  assert.equal((await call(tipsRouter, 'post', '/:token/confirm', { params: { token }, body: { paymentIntentId: 'pi_tip_1' } })).statusCode, 409);
  assert.equal(requests[0].tipPaidAt, undefined);
});

test('a second payment that races the first is refunded in full, never recorded', async () => {
  const token = await sendLink();
  const { id } = await pay(token, { percent: 25 });
  const stray = { id: 'pi_stray', amount: 10000, currency: 'usd', status: 'succeeded', metadata: { bookingRequestId: 'req-1', kind: 'tip' } };
  const result = await tips.recordTip(stray);
  assert.equal(result.duplicate, true);
  assert.deepEqual(refunds, ['pi_stray']);
  assert.equal(requests[0].tipPaymentIntentId, id); assert.equal(requests[0].tipCents, 12500);
});

test('the Stripe webhook records a tip when the customer closed the page after paying', async () => {
  const token = await sendLink();
  const intent = await call(tipsRouter, 'post', '/:token/intent', { params: { token }, body: { percent: 20 } });
  assert.equal(intent.statusCode, 200);
  Object.assign(intents.get('pi_tip_1'), { status: 'succeeded' });
  process.env.STRIPE_WEBHOOK_SECRET = 'whsec_test';
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; }, send(d) { this.body = d; return this; } };
  await require('../routes/bookingRequests').webhook({ body: JSON.stringify({ type: 'payment_intent.succeeded', data: { object: intents.get('pi_tip_1') } }), headers: {} }, res);
  assert.deepEqual(res.body, { received: true });
  assert.equal(requests[0].tipCents, 10000); assert.equal(requests[0].tipPaymentIntentId, 'pi_tip_1');
  assert.equal(ownerNotices.length, 1);
});

test('the post-session review email gets a tip link only for an untipped, approved private booking', async () => {
  const url = await tips.tipLinkForReview('req-1');
  assert.match(url, /\/tip\/[A-Za-z0-9_-]{43}$/);
  assert.equal(requests[0].tipTokens.length, 1);
  assert.equal(await tips.tipLinkForReview('public-reservation'), null);
  requests[0].tipPaidAt = new Date(); requests[0].tipCents = 5000;
  assert.equal(await tips.tipLinkForReview('req-1'), null);
});

test('booking emails show a checkout tip only on older requests that had one', async () => {
  const mails = [];
  mock('resend', { Resend: class { constructor() { this.emails = { send: async mail => { mails.push(mail); return {}; } }; } } });
  delete require.cache[require.resolve('../utils/bookingRequestEmail')];
  const { notify } = require('../utils/bookingRequestEmail');
  await notify({ ...booking({ tipCents: 7500, amountCents: 57500 }), status: 'confirmed' });
  assert.match(mails[0].html, /Tip: \$75\.00/); assert.match(mails[0].html, /Total: \$575\.00/);
  await notify({ ...booking(), status: 'confirmed' });
  assert.doesNotMatch(mails[1].html, /Tip: \$/); assert.match(mails[1].html, /Total: \$500\.00/);
  assert.match(mails[1].html, /optional/);
  await notify({ ...booking({ tipCents: 9000, tipPaidAt: new Date() }), status: 'confirmed' });
  assert.doesNotMatch(mails[2].html, /Tip: \$/, 'a post-session tip is not part of the session total');
  assert.equal(tips.alreadyTipped(booking({ tipCents: 7500 })), true);
});

test('admin can copy or share a fresh tip link without sending an email', async () => {
  const res = await call(bookingRouter, 'post', '/:id/tip-link', { params: { id: 'req-1' } });
  assert.equal(res.statusCode, 200);
  assert.match(res.body.url, /^https:\/\/saunaman-sf\.com\/tip\/[A-Za-z0-9_-]{43}$/);
  assert.equal(sent.length, 0);
  assert.ok(requests[0].completedAt); assert.equal(requests[0].tipLinkSentAt, undefined);
  const view = await call(tipsRouter, 'get', '/:token', { params: { token: tokenFrom(res.body.url) } });
  assert.equal(view.statusCode, 200);
  requests[0].status = 'pending';
  assert.equal((await call(bookingRouter, 'post', '/:id/tip-link', { params: { id: 'req-1' } })).statusCode, 409);
});

test('after tipping, a 4–5 star review is saved unapproved and offered the Google review link', async () => {
  process.env.GOOGLE_REVIEW_URL = 'https://g.page/r/saunaman/review';
  const token = await sendLink();
  await pay(token, { percent: 20 });
  const res = await call(tipsRouter, 'post', '/:token/review', { params: { token }, body: { rating: 5, text: '  Best sauna on the bay!  ' } });
  assert.equal(res.statusCode, 201);
  assert.deepEqual(res.body, { rating: 5, text: 'Best sauna on the bay!', googleReviewUrl: 'https://g.page/r/saunaman/review' });
  assert.equal(reviews.length, 1);
  assert.equal(reviews[0].bookingRequestId, 'req-1'); assert.equal(reviews[0].name, 'Dana Reyes'); assert.equal(reviews[0].approved, false);
  assert.deepEqual(reviewNotices, [{ rating: 5, text: 'Best sauna on the bay!' }]);
  const again = await call(tipsRouter, 'post', '/:token/review', { params: { token }, body: { rating: 4 } });
  assert.equal(again.statusCode, 409);
  assert.equal((await call(tipsRouter, 'get', '/:token', { params: { token } })).body.reviewed, true);
});

test('with no tip, a 1–3 star review stays private: owner is emailed, no Google link', async () => {
  process.env.GOOGLE_REVIEW_URL = 'https://g.page/r/saunaman/review';
  const token = await sendLink();
  const res = await call(tipsRouter, 'post', '/:token/review', { params: { token }, body: { rating: 2, text: 'Tent was cold' } });
  assert.equal(res.statusCode, 201);
  assert.equal(res.body.googleReviewUrl, null);
  assert.deepEqual(reviewNotices, [{ rating: 2, text: 'Tent was cold' }]);
});

test('the Google button is hidden when GOOGLE_REVIEW_URL is unset; bad reviews are refused', async () => {
  const token = await sendLink();
  for (const body of [{}, { rating: 0 }, { rating: 6 }, { rating: 4.5 }, { rating: '5' }, { rating: 5, text: 'x'.repeat(1001) }, { rating: 5, text: 42 }]) {
    assert.equal((await call(tipsRouter, 'post', '/:token/review', { params: { token }, body })).statusCode, 400, JSON.stringify(body).slice(0, 60));
  }
  const res = await call(tipsRouter, 'post', '/:token/review', { params: { token }, body: { rating: 4 } });
  assert.equal(res.statusCode, 201); assert.equal(res.body.googleReviewUrl, null);
  assert.equal((await call(tipsRouter, 'post', '/:token/review', { params: { token: 'A'.repeat(43) }, body: { rating: 5 } })).statusCode, 404);
});

test('homepage shows only approved 5-star reviews, first name and last initial', () => {
  const { displayName, googleReviewUrl } = require('../utils/sessionReviews');
  assert.equal(displayName('Dana Maria Reyes'), 'Dana R.');
  assert.equal(displayName('Cher'), 'Cher');
  assert.equal(googleReviewUrl(5, { GOOGLE_REVIEW_URL: 'https://g.page/x' }), 'https://g.page/x');
  assert.equal(googleReviewUrl(3, { GOOGLE_REVIEW_URL: 'https://g.page/x' }), null);
  assert.equal(googleReviewUrl(5, { GOOGLE_REVIEW_URL: 'javascript:alert(1)' }), null);
  assert.equal(googleReviewUrl(5, {}), null);
});
