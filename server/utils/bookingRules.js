const { DateTime } = require('luxon');

// Private sessions are billed hourly with a 2-hour minimum. Rates are in cents.
const PACKAGES = {
  1: { rateCents: 25000, comfortable: 12, maxPeople: 20 },
  2: { rateCents: 35000, comfortable: 24, maxPeople: 40 },
};
const DURATIONS = [2, 3, 4];
const OCCASION_TYPES = ['Team event / holiday party', 'Birthday or celebration', 'Run, swim or cycling club', 'Bachelor/bachelorette', 'Recovery after a race', 'Just friends', 'Other'];
const HEARD_ABOUT = ['Instagram', 'Friend', 'Salty Dogs', 'Bare Ritual', 'Google', 'Other'];

function validationError(message) {
  const error = new Error(message);
  error.validation = true;
  return error;
}

function sessionCents(tentCount, duration) {
  const pkg = PACKAGES[tentCount];
  if (!pkg || !DURATIONS.includes(duration)) throw validationError('Choose 1 or 2 tents and a 2, 3 or 4 hour session');
  return pkg.rateCents * duration;
}

// Tips are given after the session (see utils/tips.js), never at checkout.
const TIP_PERCENTS = [18, 20, 25];
const DEFAULT_TIP_PERCENT = 20;
const MIN_TIP_CENTS = 100;
// A post-session tip is a whole number of cents, at least $1 and at most 100% of the session subtotal.
function validateTip(tipCents, subtotalCents) {
  if (!Number.isInteger(tipCents) || tipCents < MIN_TIP_CENTS || tipCents > subtotalCents) throw validationError(`Tip must be between $${(MIN_TIP_CENTS / 100).toFixed(2)} and the session subtotal ($${(subtotalCents / 100).toFixed(2)})`);
  return tipCents;
}
// Resolves the customer's choice (15, 18, 20 percent of the session subtotal, or a custom amount in cents).
function tipFromChoice({ percent, customCents } = {}, subtotalCents) {
  if (percent !== undefined && percent !== null) {
    if (!TIP_PERCENTS.includes(percent)) throw validationError('Choose 18%, 20%, 25% or a custom amount');
    return validateTip(Math.round(subtotalCents * percent / 100), subtotalCents);
  }
  return validateTip(customCents, subtotalCents);
}
// Checkout no longer takes a tip. Older cached pages send tipCents: 0, which is fine;
// a real tip amount is refused so the card is never authorized for more than the page showed.
function rejectCheckoutTip(tipCents) {
  if (tipCents === undefined || tipCents === null || tipCents === '' || tipCents === 0) return;
  throw validationError('Tips are now given after your session, not at checkout. Refresh the page and try again.');
}

function validateEventInfo(body, tentCount) {
  const occasion = typeof body.occasion === 'string' ? body.occasion.trim() : '';
  if (occasion.length < 10 || occasion.length > 1000) throw validationError('Tell us about the occasion (10 to 1000 characters)');
  if (!OCCASION_TYPES.includes(body.occasionType)) throw validationError('Choose the type of occasion');
  const heardAbout = body.heardAbout || '';
  if (heardAbout && !HEARD_ABOUT.includes(heardAbout)) throw validationError('Choose how you heard about us, or leave it blank');
  const maxPeople = PACKAGES[tentCount]?.maxPeople;
  if (!Number.isInteger(body.groupSize) || body.groupSize < 1 || !maxPeople || body.groupSize > maxPeople) throw validationError(`Group size must be between 1 and ${maxPeople || 40} people for this package`);
  const notes = typeof body.notes === 'string' ? body.notes.trim() : '';
  if (notes.length > 1000) throw validationError('Notes must be 1000 characters or fewer');
  return { occasionType: body.occasionType, occasion, heardAbout, groupSize: body.groupSize, notes };
}

function validateBooking(body) {
  const { name, email, phone, tentCount, duration, date, waiverAccepted } = body;
  const start = DateTime.fromISO(date || '', { zone: 'America/Los_Angeles' }).setZone('America/Los_Angeles');
  if (!name?.trim() || name.length > 150 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email || '') || email.length > 254 || !phone?.trim() || phone.length > 60 || waiverAccepted !== true) throw validationError('Customer details and accepted waiver are required');
  if (![1, 2].includes(tentCount) || !DURATIONS.includes(duration) || !start.isValid || start.toMillis() - Date.now() < 36 * 3600000 || start.minute || start.second || start.millisecond) throw validationError('Invalid session or less than 36 hours notice');
  const sessionAmountCents = sessionCents(tentCount, duration);
  rejectCheckoutTip(body.tipCents);
  const eventInfo = validateEventInfo(body, tentCount);
  return { start: start.toJSDate(), end: start.plus({ hours: duration }).toJSDate(), sessionAmountCents, tipCents: 0, amountCents: sessionAmountCents, eventInfo };
}
function lockKeys(start, end) {
  const keys = [];
  for (let t = +start; t < +end; t += 3600000) keys.push(String(t));
  return keys;
}
function verifyIntent(request, intent) {
  // Requests made before tips existed have no sessionAmountCents; their amount is the session price.
  // A checkout tip (older requests) was part of the authorization; a post-session tip (tipPaidAt set)
  // is its own payment and never part of it.
  const checkoutTip = request.tipPaidAt ? 0 : (request.tipCents || 0);
  const expected = request.sessionAmountCents != null ? request.sessionAmountCents + checkoutTip : request.amountCents;
  if (expected !== request.amountCents || intent.id !== request.paymentIntentId || intent.metadata?.bookingRequestId !== request._id || intent.amount !== request.amountCents || intent.currency !== 'usd' || intent.capture_method !== 'manual') throw new Error('Payment does not match request');
}
function decisionDeadline(intent, now = Date.now()) {
  const before = intent.latest_charge?.payment_method_details?.card?.capture_before;
  return new Date(Math.min(now + 24 * 3600000, before ? before * 1000 - 3600000 : now + 3600000));
}
function shouldAutoApproveTest(intent, env = process.env) {
  const card = intent.latest_charge?.payment_method_details?.card;
  return env.STRIPE_AUTO_APPROVE_TEST_BOOKINGS === 'true' && env.NODE_ENV !== 'production' &&
    intent.livemode === false && intent.status === 'requires_capture' &&
    card?.brand === 'visa' && card?.last4 === '4242';
}
module.exports = { PACKAGES, DURATIONS, OCCASION_TYPES, HEARD_ABOUT, TIP_PERCENTS, DEFAULT_TIP_PERCENT, MIN_TIP_CENTS, sessionCents, validateTip, tipFromChoice, rejectCheckoutTip, validateEventInfo, validateBooking, lockKeys, verifyIntent, decisionDeadline, shouldAutoApproveTest };
