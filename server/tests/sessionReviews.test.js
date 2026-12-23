// Admin approval and homepage feed for private-session reviews, plus the owner email. Fake model and Resend.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
function mock(path, exports) { require.cache[require.resolve(path)] = { id: require.resolve(path), filename: require.resolve(path), loaded: true, exports }; }
let reviews, lastFind, mails;
const chain = rows => ({ sort() { return this; }, limit(n) { rows = rows.slice(0, n); return this; }, lean: async () => rows });
mock('../models/SessionReview', {
  find: q => { lastFind = q; return chain(reviews.filter(r => !q || ((q.approved === undefined || r.approved === q.approved) && (q.rating === undefined || r.rating === q.rating) && (!q.text || r.text !== q.text.$ne)))); },
  findOneAndUpdate: async (q, u) => { const r = reviews.find(x => x._id === q._id); if (r) Object.assign(r, u.$set); return r || null; },
});
mock('resend', { Resend: class { constructor() { this.emails = { send: async mail => { mails.push(mail); return {}; } }; } } });
const { publicRouter, adminRouter } = require('../routes/sessionReviews');
const { notifyReview } = require('../utils/tipEmail');
function handler(router, method, path) { return router.stack.find(l => l.route?.path === path && l.route.methods[method]).route.stack.at(-1).handle; }
async function call(router, method, path, req = {}) {
  const res = { statusCode: 200, status(c) { this.statusCode = c; return this; }, json(d) { this.body = d; return this; } };
  await handler(router, method, path)({ params: {}, body: {}, ...req }, res); return res;
}
beforeEach(() => {
  mails = [];
  reviews = [
    { _id: 'a', bookingRequestId: 'r1', name: 'Dana Reyes', rating: 5, text: 'Magic at sunset', approved: true },
    { _id: 'b', bookingRequestId: 'r2', name: 'Sam Lee', rating: 5, text: 'Loved it', approved: false },
    { _id: 'c', bookingRequestId: 'r3', name: 'Kim Ng', rating: 4, text: 'Great', approved: true },
    { _id: 'd', bookingRequestId: 'r4', name: 'Al Fox', rating: 5, text: '', approved: true },
  ];
});

test('homepage feed lists only approved 5-star reviews with text, without surnames or booking ids', async () => {
  const res = await call(publicRouter, 'get', '/featured');
  assert.deepEqual(res.body.map(r => r._id), ['a']);
  assert.deepEqual(Object.keys(res.body[0]).sort(), ['_id', 'createdAt', 'name', 'stars', 'text']);
  assert.equal(res.body[0].name, 'Dana R.'); assert.equal(res.body[0].stars, 5);
});

test('admin lists every review and toggles approval', async () => {
  assert.equal((await call(adminRouter, 'get', '/')).body.length, 4);
  assert.equal(lastFind, undefined);
  const res = await call(adminRouter, 'patch', '/:id', { params: { id: 'b' }, body: { approved: true } });
  assert.equal(res.statusCode, 200); assert.equal(reviews[1].approved, true);
  assert.equal((await call(adminRouter, 'patch', '/:id', { params: { id: 'b' }, body: { approved: 'yes' } })).statusCode, 400);
  assert.equal((await call(adminRouter, 'patch', '/:id', { params: { id: 'zzz' }, body: { approved: false } })).statusCode, 404);
});

test('owner email flags 1–3 star reviews as private feedback and escapes guest text', async () => {
  const request = { _id: 'r9', start: new Date(), customer: { email: 'g@example.com', phone: '555' } };
  await notifyReview({ _id: 'x', name: 'Sam', rating: 2, text: 'Too <b>cold</b>' }, request);
  assert.match(mails[0].subject, /Private feedback — 2\/5/);
  assert.match(mails[0].html, /Too &lt;b&gt;cold&lt;\/b&gt;/);
  assert.deepEqual(mails[0].to, ['support@saunaman-sf.com']);
  await notifyReview({ _id: 'y', name: 'Dana', rating: 5, text: '' }, request);
  assert.match(mails[1].subject, /New 5-star review from Dana/);
  assert.doesNotMatch(mails[1].html, /Private feedback/);
});
