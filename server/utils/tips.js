// Post-session tips for private bookings. After a session ends, the owner marks the booking
// complete from the admin dashboard, which emails the customer a tip link (/tip/:token).
// The customer picks 18% / 20% (default) / 25% / custom / no tip (percent of the session subtotal) and pays
// with a separate, automatically captured PaymentIntent. A booking can be tipped once.
const crypto = require('crypto');
const Request = require('../models/BookingRequest');
const Event = require('../models/Event');
const { stripe } = require('./stripe');
const { TIP_PERCENTS, DEFAULT_TIP_PERCENT, MIN_TIP_CENTS, tipFromChoice } = require('./bookingRules');
const sessionReviews = require('./sessionReviews');
const tipEmail = require('./tipEmail');

const TOKEN_TTL_MS = 30 * 24 * 3600000;
const MAX_TOKENS = 10;
const TOKEN_RE = /^[A-Za-z0-9_-]{43}$/; // 32 random bytes, base64url

function tipError(message, status) { const error = new Error(message); error.status = status; return error; }
const hashToken = token => crypto.createHash('sha256').update(String(token)).digest('hex');
const appUrl = () => process.env.APP_URL || 'http://localhost:3000';
const sessionCents = request => request.sessionAmountCents ?? request.amountCents;
// Older requests may carry a tip taken at checkout; either kind means the booking is already tipped.
const alreadyTipped = request => !!request.tipPaidAt || (request.tipCents || 0) > 0;

// The admin can move or cancel the event after approval, so the Event (same _id) wins when present.
function sessionTimes(request, event) {
  if (event?.date) {
    const start = new Date(event.date);
    return { start, end: new Date(+start + (event.duration ?? (request.duration || 2) * 60) * 60000) };
  }
  return { start: new Date(request.start), end: new Date(request.end) };
}
function eventInactive(event) {
  return !!event && (!!event.deletedAt || ['cancelled', 'cancelling'].includes(event.cancellationState));
}

// Issues a new tip link. Earlier links stay valid until their own expiry.
async function issueTipLink(request, now = new Date()) {
  const token = crypto.randomBytes(32).toString('base64url');
  const entry = { hash: hashToken(token), expiresAt: new Date(+now + TOKEN_TTL_MS) };
  await Request.updateOne({ _id: request._id }, { $push: { tipTokens: { $each: [entry], $slice: -MAX_TOKENS } } });
  return { token, url: `${appUrl()}/tip/${token}`, expiresAt: entry.expiresAt };
}

// Finds the booking behind a tip link. Throws 404 for unknown links and 410 for expired ones,
// unless allowExpired (used to finish recording a payment that already went through).
async function findByToken(token, { now = new Date(), allowExpired = false } = {}) {
  if (typeof token !== 'string' || !TOKEN_RE.test(token)) throw tipError('This tip link is not valid.', 404);
  const hash = hashToken(token);
  const request = await Request.findOne({ 'tipTokens.hash': hash });
  const entry = request?.tipTokens?.find(t => t.hash === hash);
  if (!request || !entry || request.status !== 'confirmed') throw tipError('This tip link is not valid.', 404);
  if (!allowExpired && !alreadyTipped(request) && new Date(entry.expiresAt) <= now) throw tipError('This tip link has expired. Reply to your booking email if you would still like to leave a tip.', 410);
  return request;
}

const PACKAGE_NAMES = { 1: '1 Tent', 2: '2 Tents' };
// What the tip page shows: nothing beyond the session and the customer's first name.
async function publicView(request) {
  const event = await Event.findById(request._id);
  const { start, end } = sessionTimes(request, event);
  const subtotal = sessionCents(request);
  const location = event?.location?.address || event?.location?.name ? event.location : request.location;
  return {
    firstName: String(request.customer?.name || '').trim().split(/\s+/)[0] || '',
    session: {
      start, end, duration: request.duration, tentCount: request.tentCount, packageName: PACKAGE_NAMES[request.tentCount] || 'Private session',
      location: { name: location?.name || '', address: location?.address || '' },
    },
    sessionAmountCents: subtotal,
    options: TIP_PERCENTS.map(percent => ({ percent, cents: Math.round(subtotal * percent / 100) })),
    defaultPercent: DEFAULT_TIP_PERCENT,
    reviewed: await sessionReviews.hasReview(request._id),
    minTipCents: MIN_TIP_CENTS, maxTipCents: subtotal,
    tipped: alreadyTipped(request),
    tipCents: alreadyTipped(request) ? request.tipCents : 0,
    tipPaidAt: request.tipPaidAt || null,
  };
}

function checkIntent(request, intent) {
  if (intent.metadata?.kind !== 'tip' || intent.metadata?.bookingRequestId !== request._id || intent.currency !== 'usd' || !Number.isInteger(intent.amount)) throw tipError('Payment does not match this booking.', 409);
}

// Records a succeeded tip payment exactly once. Called by the tip page after payment and by
// the Stripe webhook as a backstop. Returns { request, recorded, duplicate }.
async function recordTip(intent, { now = new Date() } = {}) {
  if (intent?.metadata?.kind !== 'tip') return { recorded: false };
  const request = await Request.findById(intent.metadata.bookingRequestId);
  if (!request) return { recorded: false };
  checkIntent(request, intent);
  if (intent.status !== 'succeeded') throw tipError('Your payment has not completed yet.', 409);
  if (request.tipPaymentIntentId === intent.id) return { request, recorded: false };
  const updated = await Request.findOneAndUpdate(
    { _id: request._id, tipPaidAt: null, tipCents: { $in: [0, null] } },
    { $set: { tipCents: intent.amount, tipPaidAt: now, tipPaymentIntentId: intent.id }, $unset: { tipPendingIntentId: 1 } },
    { new: true },
  );
  if (!updated) {
    // A different payment already tipped this booking: give this one back in full.
    const fresh = await Request.findById(request._id);
    if (fresh?.tipPaymentIntentId === intent.id) return { request: fresh, recorded: false };
    await stripe.refunds.create({ payment_intent: intent.id }, { idempotencyKey: `tip-duplicate-${intent.id}` });
    return { request: fresh, recorded: false, duplicate: true };
  }
  try { await tipEmail.notifyTipPaid(updated); }
  catch (e) { console.error('Tip notification email failed:', e.message); }
  return { request: updated, recorded: true };
}

const REUSABLE = ['requires_payment_method', 'requires_confirmation', 'requires_action'];
// Creates (or reuses and re-prices) the tip PaymentIntent for a booking. One open intent per booking.
async function tipIntent(request, choice) {
  if (alreadyTipped(request)) throw tipError('Thank you, this session has already been tipped.', 409);
  let amount;
  try { amount = tipFromChoice(choice, sessionCents(request)); }
  catch (e) { throw tipError(e.message, 400); }
  if (request.tipPendingIntentId) {
    const existing = await stripe.paymentIntents.retrieve(request.tipPendingIntentId);
    if (existing.status === 'succeeded') { await recordTip(existing); throw tipError('Thank you, this session has already been tipped.', 409); }
    if (existing.status === 'processing') throw tipError('Your tip is already processing.', 409);
    if (REUSABLE.includes(existing.status)) {
      checkIntent(request, existing);
      const intent = existing.amount === amount ? existing : await stripe.paymentIntents.update(existing.id, { amount });
      return { clientSecret: intent.client_secret, amountCents: amount };
    }
  }
  const intent = await stripe.paymentIntents.create({
    amount, currency: 'usd', payment_method_types: ['card'], // card includes Apple Pay and Google Pay
    description: 'Tip for the Sauna Man crew', receipt_email: request.customer?.email || undefined,
    metadata: { bookingRequestId: request._id, kind: 'tip' },
  }, { idempotencyKey: `tip-${request._id}-${request.tipPendingIntentId || 'first'}-${amount}` });
  const saved = await Request.findOneAndUpdate({ _id: request._id, tipPendingIntentId: request.tipPendingIntentId ?? null }, { $set: { tipPendingIntentId: intent.id } }, { new: true });
  if (!saved && intent.id !== (await Request.findById(request._id))?.tipPendingIntentId) {
    // Another tab started a tip at the same moment; keep theirs.
    await stripe.paymentIntents.cancel(intent.id).catch(() => {});
    throw tipError('A tip payment for this session was just started. Refresh the page.', 409);
  }
  return { clientSecret: intent.client_secret, amountCents: amount };
}

// Customer confirms payment from the tip page.
async function confirmTip(request, paymentIntentId) {
  if (typeof paymentIntentId !== 'string' || ![request.tipPendingIntentId, request.tipPaymentIntentId].includes(paymentIntentId)) throw tipError('Payment does not match this booking.', 409);
  const intent = await stripe.paymentIntents.retrieve(paymentIntentId);
  const result = await recordTip(intent);
  if (result.duplicate) throw tipError('This session was already tipped, so this payment has been refunded in full.', 409);
  return result.request || request;
}

// A booking can get a tip link once it is approved, still active, finished and not yet tipped.
async function completable(id, now) {
  const request = await Request.findById(id);
  if (!request) throw tipError('Booking not found', 404);
  if (request.status !== 'confirmed') throw tipError('Only approved bookings can be marked complete.', 409);
  const event = await Event.findById(request._id);
  if (eventInactive(event)) throw tipError('This booking was cancelled.', 409);
  if (sessionTimes(request, event).end > now) throw tipError('This session has not ended yet.', 409);
  if (alreadyTipped(request)) throw tipError('This booking has already been tipped.', 409);
  return { request, event };
}

// Admin: mark a finished, approved private session complete and email the customer a tip link.
async function markCompleteAndSendLink(id, { now = new Date() } = {}) {
  const { request, event } = await completable(id, now);
  const link = await issueTipLink(request, now);
  await tipEmail.sendTipLink(request, link.url, { event, id: hashToken(link.token).slice(0, 16) });
  const updated = await Request.findOneAndUpdate({ _id: request._id }, { $set: { completedAt: request.completedAt || now, tipLinkSentAt: now } }, { new: true });
  return updated || request;
}

// Admin: a tip link for the owner to text the customer himself (copy or share). Marks the session
// complete but sends no email. Returns { url, expiresAt }; only the admin's browser sees the token.
async function tipLinkForAdmin(id, { now = new Date() } = {}) {
  const { request } = await completable(id, now);
  const link = await issueTipLink(request, now);
  await Request.findOneAndUpdate({ _id: request._id }, { $set: { completedAt: request.completedAt || now } }, { new: true });
  return { url: link.url, expiresAt: link.expiresAt };
}

// For the existing post-session review email: a tip link for a private booking that can still be tipped.
async function tipLinkForReview(reservationId, { now = new Date() } = {}) {
  try {
    const request = await Request.findById(reservationId);
    if (!request || request.status !== 'confirmed' || alreadyTipped(request)) return null;
    return (await issueTipLink(request, now)).url;
  } catch (e) { console.error('Unable to create a tip link:', e.message); return null; }
}

// Admin list output: never send token hashes to the browser.
function adminView(request) {
  const { tipTokens, ...rest } = request;
  return { ...rest, tipLinkActive: !!tipTokens?.some(t => new Date(t.expiresAt) > new Date()) };
}

module.exports = { TOKEN_TTL_MS, hashToken, alreadyTipped, sessionTimes, issueTipLink, findByToken, publicView, recordTip, tipIntent, confirmTip, markCompleteAndSendLink, tipLinkForAdmin, tipLinkForReview, adminView };
