const { test } = require('node:test');
const assert = require('node:assert/strict');
const { validateBooking, sessionCents, validateTip, tipFromChoice, verifyIntent, OCCASION_TYPES, HEARD_ABOUT } = require('../utils/bookingRules');
const { createSameDayRule, sameLocation, locationKey } = require('../utils/sameDayLocation');

function valid(overrides = {}) {
  return {
    name: 'Test', email: 'test@example.com', phone: '5551234567', waiverAccepted: true,
    tentCount: 1, duration: 2, date: '2099-01-03T17:00:00-08:00',
    occasionType: 'Run, swim or cycling club', occasion: "Our swim club's end-of-season party", groupSize: 15,
    ...overrides,
  };
}

test('hourly pricing with a 2-hour minimum: $250/hr for 1 tent, $350/hr for 2 tents', () => {
  const expected = { 1: { 2: 50000, 3: 75000, 4: 100000 }, 2: { 2: 70000, 3: 105000, 4: 140000 } };
  for (const tents of [1, 2]) for (const hours of [2, 3, 4]) {
    assert.equal(sessionCents(tents, hours), expected[tents][hours]);
    const result = validateBooking(valid({ tentCount: tents, duration: hours, groupSize: 12 }));
    assert.equal(result.sessionAmountCents, expected[tents][hours]);
    assert.equal(result.amountCents, expected[tents][hours]);
  }
  assert.throws(() => validateBooking(valid({ duration: 1 })), /Invalid session/);
  assert.throws(() => validateBooking(valid({ tentCount: 3 })), /Invalid session/);
});

test('checkout takes no tip: the total is the session price and a tip amount is refused', () => {
  for (const tipCents of [undefined, null, '', 0]) {
    const result = validateBooking(valid({ tipCents }));
    assert.equal(result.tipCents, 0);
    assert.equal(result.amountCents, 50000);
  }
  for (const tipCents of [9000, 1, -1, '500']) {
    assert.throws(() => validateBooking(valid({ tipCents })), /after your session/, `tip ${tipCents} should be rejected`);
  }
});

test('post-session tip is whole cents from $1 up to 100% of the session subtotal', () => {
  assert.equal(validateTip(100, 50000), 100);
  assert.equal(validateTip(50000, 50000), 50000);
  for (const tipCents of [undefined, 0, 99, -1, 50001, 10.5, '500', NaN, Infinity]) {
    assert.throws(() => validateTip(tipCents, 50000), /Tip must be/, `tip ${tipCents} should be rejected`);
  }
  assert.equal(tipFromChoice({ percent: 25 }, 50000), 12500);
  assert.equal(tipFromChoice({ percent: 18 }, 50000), 9000);
  assert.equal(tipFromChoice({ percent: 20 }, 105000), 21000);
  assert.equal(tipFromChoice({ customCents: 2500 }, 50000), 2500);
  assert.throws(() => tipFromChoice({ percent: 15 }, 50000), /18%, 20%, 25%/);
  assert.throws(() => tipFromChoice({ customCents: 60000 }, 50000), /Tip must be/);
  assert.throws(() => tipFromChoice({}, 50000), /Tip must be/);
});

test('payment verification: checkout tips on older requests count, post-session tips do not', () => {
  const request = { _id: 'r', paymentIntentId: 'pi', sessionAmountCents: 50000, tipCents: 7500, amountCents: 57500 };
  const intent = { id: 'pi', metadata: { bookingRequestId: 'r' }, amount: 57500, currency: 'usd', capture_method: 'manual' };
  verifyIntent(request, intent);
  assert.throws(() => verifyIntent(request, { ...intent, amount: 50000 }));
  assert.throws(() => verifyIntent({ ...request, amountCents: 50000 }, { ...intent, amount: 50000 }));
  // Requests created before tips existed still verify on their stored amount.
  verifyIntent({ _id: 'r', paymentIntentId: 'pi', amountCents: 45000 }, { ...intent, amount: 45000 });
  // A tip paid after the session is its own payment, not part of the session authorization.
  verifyIntent({ _id: 'r', paymentIntentId: 'pi', sessionAmountCents: 50000, amountCents: 50000, tipCents: 9000, tipPaidAt: new Date() }, { ...intent, amount: 50000 });
});

test('event info: occasion text, type, optional source and group size are validated and returned', () => {
  const result = validateBooking(valid({ heardAbout: 'Salty Dogs', notes: '  One guest uses a wheelchair  ', occasion: '  Our swim club party  ' }));
  assert.deepEqual(result.eventInfo, { occasionType: 'Run, swim or cycling club', occasion: 'Our swim club party', heardAbout: 'Salty Dogs', groupSize: 15, notes: 'One guest uses a wheelchair' });
  assert.equal(validateBooking(valid()).eventInfo.heardAbout, '');
  for (const occasionType of OCCASION_TYPES) assert.doesNotThrow(() => validateBooking(valid({ occasionType })));
  for (const heardAbout of HEARD_ABOUT) assert.doesNotThrow(() => validateBooking(valid({ heardAbout })));
  assert.throws(() => validateBooking(valid({ occasion: undefined })), /occasion/);
  assert.throws(() => validateBooking(valid({ occasion: 'short     ' })), /occasion/); // 5 chars once trimmed
  assert.throws(() => validateBooking(valid({ occasion: 'x'.repeat(1001) })), /occasion/);
  assert.doesNotThrow(() => validateBooking(valid({ occasion: 'x'.repeat(1000) })));
  assert.throws(() => validateBooking(valid({ occasionType: 'Wedding' })), /type of occasion/);
  assert.throws(() => validateBooking(valid({ occasionType: undefined })), /type of occasion/);
  assert.throws(() => validateBooking(valid({ heardAbout: 'TikTok' })), /heard/);
  assert.throws(() => validateBooking(valid({ notes: 'x'.repeat(1001) })), /Notes/);
});

test('group size is capped at 20 for 1 tent and 40 for 2 tents', () => {
  assert.doesNotThrow(() => validateBooking(valid({ groupSize: 20 })));
  assert.throws(() => validateBooking(valid({ groupSize: 21 })), /Group size/);
  assert.doesNotThrow(() => validateBooking(valid({ tentCount: 2, groupSize: 40 })));
  assert.throws(() => validateBooking(valid({ tentCount: 2, groupSize: 41 })), /Group size/);
  for (const groupSize of [0, -3, 12.5, '12', undefined]) assert.throws(() => validateBooking(valid({ groupSize })), /Group size/);
});

// Minimal in-memory model supporting the query operators the same-day rule uses.
function matches(doc, query) {
  return Object.entries(query).every(([key, cond]) => {
    if (key === '$or') return cond.some(q => matches(doc, q));
    const value = doc[key];
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      return Object.entries(cond).every(([op, arg]) => ({
        $gte: () => value >= arg, $lte: () => value <= arg, $gt: () => value > arg,
        $ne: () => value !== arg, $in: () => arg.includes(value),
      })[op]());
    }
    return value === cond;
  });
}
function model(docs) {
  return {
    docs,
    findOne: async (query, projection, options = {}) => {
      const [[field, dir]] = Object.entries(options.sort || { _id: 1 });
      return docs.filter(d => matches(d, query)).sort((a, b) => (a[field] > b[field] ? 1 : -1) * dir)[0] || null;
    },
  };
}
const baker = { name: 'Baker Beach', address: 'Baker Beach, San Francisco, CA 94129' };
const ocean = { name: 'Ocean Beach', address: 'Ocean Beach, San Francisco, CA 94122' };
const day = new Date('2099-01-03T17:00:00-08:00');
const sameDayMorning = new Date('2099-01-03T09:00:00-08:00');
const nextDay = new Date('2099-01-04T17:00:00-08:00');
const now = new Date('2098-12-30T12:00:00-08:00');

test('same-day rule: a confirmed private event fixes the location for that San Francisco day', async () => {
  const rule = createSameDayRule({ Event: model([{ _id: 'e', type: 'private', booked: true, date: sameDayMorning, location: baker }]), Request: model([]) });
  assert.deepEqual(await rule.dayLocation(day, now), baker);
  assert.equal(await rule.conflictFor(day, baker, now), null);
  assert.deepEqual(await rule.conflictFor(day, ocean, now), baker);
  assert.equal(await rule.conflictFor(nextDay, ocean, now), null);
  // 11 PM Pacific on Jan 3 is still Jan 3 in San Francisco even though it is Jan 4 UTC.
  assert.deepEqual(await rule.conflictFor(new Date('2099-01-03T23:00:00-08:00'), ocean, now), baker);
});

test('same-day rule ignores cancelled events and public events', async () => {
  const rule = createSameDayRule({ Event: model([
    { _id: 'cancelled', type: 'private', booked: false, date: sameDayMorning, location: baker },
    { _id: 'public', type: 'public', booked: true, date: sameDayMorning, location: baker },
  ]), Request: model([]) });
  assert.equal(await rule.conflictFor(day, ocean, now), null);
});

test('same-day rule counts pending, approving and unexpired checkout requests', async () => {
  for (const request of [
    { status: 'pending', deadline: new Date(+now + 3600000) },
    { status: 'approving', deadline: new Date(+now + 3600000) },
    { status: 'checkout', deadline: new Date(+now + 600000) },
  ]) {
    const rule = createSameDayRule({ Event: model([]), Request: model([{ _id: 'r', createdAt: now, start: sameDayMorning, location: baker, ...request }]) });
    assert.deepEqual(await rule.conflictFor(day, ocean, now), baker, request.status);
    assert.equal(await rule.conflictFor(day, baker, now), null, request.status);
  }
});

test('same-day rule ignores expired checkout holds and finished requests', async () => {
  for (const status of ['denied', 'expired', 'expiring', 'denying', 'confirmed']) {
    const rule = createSameDayRule({ Event: model([]), Request: model([{ _id: 'r', status, createdAt: now, deadline: new Date(+now + 3600000), start: sameDayMorning, location: baker }]) });
    assert.equal(await rule.conflictFor(day, ocean, now), null, status);
  }
  const stale = createSameDayRule({ Event: model([]), Request: model([{ _id: 'r', status: 'checkout', createdAt: now, deadline: new Date(+now - 1), start: sameDayMorning, location: baker }]) });
  assert.equal(await stale.conflictFor(day, ocean, now), null);
});

test('same-day rule: when two active requests race, the earliest keeps the day', async () => {
  const requests = [
    { _id: 'later', status: 'checkout', createdAt: new Date(+now + 5), deadline: new Date(+now + 600000), start: day, location: ocean },
    { _id: 'first', status: 'checkout', createdAt: now, deadline: new Date(+now + 600000), start: sameDayMorning, location: baker },
  ];
  const rule = createSameDayRule({ Event: model([]), Request: model(requests) });
  assert.equal(await rule.conflictFor(day, baker, now), null);
  assert.deepEqual(await rule.conflictFor(day, ocean, now), baker);
});

test('custom locations compare by address, ignoring case and spacing', () => {
  assert.ok(sameLocation({ name: 'Spot', address: '1 Main St,  SF' }, { name: 'Other', address: '1 main st, sf' }));
  assert.ok(!sameLocation(baker, ocean));
  assert.ok(!sameLocation({}, {}));
  assert.equal(locationKey({ name: 'Only a name' }), 'only a name');
});

test('custom pins within ~200 m count as the same place; farther pins and other presets do not', () => {
  const pin = { name: 'Custom address', address: 'Great Meadow, Fort Mason, San Francisco', lat: 37.8063, lng: -122.431 };
  const near = { name: 'Custom address', address: 'Fort Mason Center, San Francisco', lat: 37.8063 + 180 / 111320, lng: -122.431 };
  const far = { name: 'Custom address', address: 'Marina Green, San Francisco', lat: 37.8063 + 300 / 111320, lng: -122.431 };
  assert.ok(sameLocation(pin, near));
  assert.ok(!sameLocation(pin, far));
  assert.ok(!sameLocation(pin, { name: 'Custom address', address: 'Marina Green, San Francisco' })); // no coordinates to compare
  assert.ok(!sameLocation({ ...pin, lat: null, lng: null }, { ...near, lat: null, lng: null }));
  const { LOCATIONS } = require('../routes/privateBookings');
  for (const a of LOCATIONS) for (const b of LOCATIONS) assert.equal(sameLocation(a, b), a.id === b.id, `${a.id} vs ${b.id}`);
});

test('distanceMeters and the Bay Area bounds', () => {
  const { distanceMeters, inBayArea, customLocation } = require('../utils/bookingLocation');
  const d = distanceMeters({ lat: 37.806639, lng: -122.448406 }, { lat: 37.8068063, lng: -122.4693364 });
  assert.ok(d > 1700 && d < 1950, String(d)); // Crissy Field to West Bluff
  assert.ok(inBayArea(37.8068063, -122.4693364)); assert.ok(inBayArea(37.3382, -121.8863)); // San Jose
  assert.ok(!inBayArea(38.5816, -121.4944)); // Sacramento
  assert.deepEqual(customLocation({ address: '1  Ferry   Building, SF', lat: '37.7955', lng: '-122.3937' }), { name: 'Custom address', address: '1 Ferry Building, SF', lat: 37.7955, lng: -122.3937 });
});

test('owner and customer emails label a custom address and link its pin', () => {
  const { locationHtml } = require('../utils/bookingRequestEmail');
  const html = locationHtml({ name: 'Custom address', address: 'Great Meadow, Fort Mason <SF>', lat: 37.8063, lng: -122.431 });
  assert.match(html, /Custom address:<\/strong> Great Meadow, Fort Mason &lt;SF&gt;/);
  assert.match(html, /query=37\.8063%2C-122\.431/);
  assert.match(locationHtml({ name: 'Baker Beach', address: 'Baker Beach, San Francisco, CA 94129' }), /Baker Beach — Baker Beach, San Francisco/);
});
