// Drives POST /api/private-booking-requests with fake models and providers: no database, charge or email.
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

function mock(path, exports) { require.cache[require.resolve(path)] = { id: require.resolve(path), filename: require.resolve(path), loaded: true, exports }; }
let events = [], requests = [], created = [], intents = 0, abandoned = [];
function matches(doc, query) {
  return Object.entries(query).every(([key, cond]) => {
    if (key === '$or') return cond.some(q => matches(doc, q));
    const value = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) return Object.entries(cond).every(([op, arg]) => ({ $gte: () => value >= arg, $lte: () => value <= arg, $gt: () => value > arg, $ne: () => value !== arg, $in: () => arg.includes(value) })[op]());
    return value === cond;
  });
}
const first = (docs, query, options = {}) => {
  const [[field, dir]] = Object.entries(options.sort || { _id: 1 });
  return docs.filter(d => matches(d, query)).sort((a, b) => (a[field] > b[field] ? 1 : -1) * dir)[0] || null;
};
mock('../models/Event', { findOne: async (q, p, o) => first(events, q, o) });
mock('../models/BookingRequest', {
  findOne: async (q, p, o) => first(requests, q, o),
  findOneAndUpdate: async (q, update) => { const r = first(requests, q); if (r) Object.assign(r, update.$set); return r; },
  create: async data => { const r = { _id: `req-${requests.length + 1}`, createdAt: new Date(), status: 'checkout', ...data, save: async () => {} }; requests.push(r); created.push(r); return r; },
});
mock('../models/BookingSlotLock', {});
mock('../utils/stripe', { stripe: { paymentIntents: { retrieve: async () => ({ client_secret: 'secret', status: 'requires_payment_method' }) } } });
mock('../utils/availability', { isAllowed: async () => true });
mock('../utils/googleCalendar', { busy: async () => [] });
mock('../utils/bookingRequests', {
  acquire: async () => {}, localConflict: async () => false,
  intentFor: async request => { intents++; request.paymentIntentId = 'pi'; return { client_secret: 'secret' }; },
  processRequest: async id => abandoned.push(id),
});
const router = require('../routes/bookingRequests')((req, res, next) => next());
function handler(method, path) {
  return router.stack.find(layer => layer.route?.path === path && layer.route.methods[method]).route.stack.at(-1).handle;
}
async function call(method, path, body, params = {}) {
  const res = { statusCode: 200, status(code) { this.statusCode = code; return this; }, json(data) { this.body = data; return this; } };
  await handler(method, path)({ body, params }, res);
  return res;
}
function body(overrides = {}) {
  return { name: 'Test', email: 'test@example.com', phone: '5551234567', waiverAccepted: true, tentCount: 1, duration: 2, date: '2099-01-03T17:00:00-08:00', occasionType: 'Just friends', occasion: 'Sunset sauna for six friends', groupSize: 6, locationId: 'ocean-beach', tipCents: 7500, ...overrides };
}
const baker = { name: 'Baker Beach', address: 'Baker Beach, San Francisco, CA 94129' };
beforeEach(() => { events = []; requests = []; created = []; intents = 0; abandoned = []; });

test('creates a request storing session, tip, total and event info', async () => {
  const res = await call('post', '/', body({ heardAbout: 'Instagram' }));
  assert.equal(res.statusCode, 201);
  assert.equal(created.length, 1);
  const r = created[0];
  assert.equal(r.sessionAmountCents, 50000); assert.equal(r.tipCents, 7500); assert.equal(r.amountCents, 57500);
  assert.deepEqual(r.eventInfo, { occasionType: 'Just friends', occasion: 'Sunset sauna for six friends', heardAbout: 'Instagram', groupSize: 6, notes: '' });
  assert.deepEqual(r.location, { name: 'Ocean Beach', address: 'Ocean Beach, San Francisco, CA 94122' });
});

test('rejects invalid tip and event info with a specific message before creating anything', async () => {
  for (const [overrides, pattern] of [[{ tipCents: 50001 }, /Tip/], [{ occasion: 'too short' }, /occasion/], [{ groupSize: 21 }, /Group size/]]) {
    const res = await call('post', '/', body(overrides));
    assert.equal(res.statusCode, 400); assert.match(res.body.error, pattern);
  }
  assert.equal(created.length, 0);
});

test('rejects a different location on a day with a confirmed private event', async () => {
  events.push({ _id: 'e', type: 'private', booked: true, date: new Date('2099-01-03T10:00:00-08:00'), location: baker });
  const res = await call('post', '/', body());
  assert.equal(res.statusCode, 409); assert.match(res.body.error, /another location/);
  assert.equal(created.length, 0);
  assert.equal((await call('post', '/', body({ locationId: 'baker-beach' }))).statusCode, 201);
});

test('rejects a different location on a day with a pending request; allows it once that request is denied', async () => {
  requests.push({ _id: 'pending', status: 'pending', createdAt: new Date(0), start: new Date('2099-01-03T10:00:00-08:00'), deadline: new Date(Date.now() + 3600000), location: baker });
  assert.equal((await call('post', '/', body())).statusCode, 409);
  requests[0].status = 'denied';
  assert.equal((await call('post', '/', body())).statusCode, 201);
});

test('abandon releases a checkout request only with its client secret', async () => {
  requests.push({ _id: 'held', status: 'checkout', paymentIntentId: 'pi' });
  assert.equal((await call('post', '/:id/abandon', { clientSecret: 'wrong' }, { id: 'held' })).statusCode, 404);
  assert.equal(requests[0].status, 'checkout');
  const res = await call('post', '/:id/abandon', { clientSecret: 'secret' }, { id: 'held' });
  assert.equal(res.statusCode, 200);
  assert.equal(requests[0].status, 'expiring'); assert.equal(requests[0].noticeStatus, 'expired');
  assert.deepEqual(abandoned, ['held']);
});

test('available-locations narrows to the location of an active request or confirmed event that day', async () => {
  const locationsRouter = require('../routes/privateBookings');
  const available = locationsRouter.stack.find(layer => layer.route?.path === '/available-locations').route.stack.at(-1).handle;
  const get = async date => { const res = { status(code) { this.statusCode = code; return this; }, json(data) { this.body = data; return this; } }; await available({ query: { date } }, res); return res.body; };
  assert.equal((await get('2099-01-03')).length, 5);
  requests.push({ _id: 'hold', status: 'checkout', createdAt: new Date(0), start: new Date('2099-01-03T10:00:00-08:00'), deadline: new Date(Date.now() + 600000), location: baker });
  const locked = await get('2099-01-03');
  assert.equal(locked.length, 1); assert.equal(locked[0].id, 'baker-beach'); assert.equal(locked[0].locked, true);
  assert.equal((await get('2099-01-04')).length, 5);
  requests[0].deadline = new Date(Date.now() - 1); // checkout hold expired
  assert.equal((await get('2099-01-03')).length, 5);
  events.push({ _id: 'e', type: 'private', booked: true, date: new Date('2099-01-03T12:00:00-08:00'), location: { name: 'Fort Mason lawn', address: '2 Marina Blvd, San Francisco, CA' } });
  const custom = await get('2099-01-03');
  assert.equal(custom.length, 1); assert.equal(custom[0].custom, true); assert.equal(custom[0].address, '2 Marina Blvd, San Francisco, CA');
});
