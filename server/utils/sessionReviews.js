// Reviews left on the tip page after a private session (after paying a tip or choosing no tip).
// 4–5 stars: the guest is offered the public Google review link (GOOGLE_REVIEW_URL, hidden if unset).
// 1–3 stars: kept private; the owner gets the feedback by email. The owner is emailed for every review.
const SessionReview = require('../models/SessionReview');
const tipEmail = require('./tipEmail');

const MAX_TEXT = 1000;
function reviewError(message, status) { const error = new Error(message); error.status = status; return error; }

function validateReview(body = {}) {
  const rating = body.rating;
  if (!Number.isInteger(rating) || rating < 1 || rating > 5) throw reviewError('Choose a rating from 1 to 5 stars.', 400);
  if (body.text !== undefined && body.text !== null && typeof body.text !== 'string') throw reviewError('Review text must be text.', 400);
  const text = (body.text || '').trim();
  if (text.length > MAX_TEXT) throw reviewError(`Please keep your review under ${MAX_TEXT} characters.`, 400);
  return { rating, text };
}

const googleReviewUrl = (rating, env = process.env) => (rating >= 4 && /^https:\/\//.test(env.GOOGLE_REVIEW_URL || '') ? env.GOOGLE_REVIEW_URL : null);

async function createReview(request, body) {
  const { rating, text } = validateReview(body);
  let review;
  try {
    review = await SessionReview.create({ bookingRequestId: request._id, name: String(request.customer?.name || 'Guest').trim() || 'Guest', rating, text });
  } catch (e) {
    if (e.code === 11000) throw reviewError('Thanks, you have already left a review for this session.', 409);
    throw e;
  }
  try { await tipEmail.notifyReview(review, request); }
  catch (e) { console.error('Review notification email failed:', e.message); }
  return { review, googleReviewUrl: googleReviewUrl(rating) };
}

async function hasReview(requestId) {
  return !!(await SessionReview.exists({ bookingRequestId: requestId }));
}

// Homepage: approved 5-star reviews with text, shown as first name + last initial.
function displayName(name) {
  const [first, ...rest] = String(name || 'Guest').trim().split(/\s+/);
  const last = rest.at(-1);
  return last ? `${first} ${last[0].toUpperCase()}.` : first;
}
async function featured(limit = 6) {
  const reviews = await SessionReview.find({ approved: true, rating: 5, text: { $ne: '' } }).sort({ createdAt: -1 }).limit(limit).lean();
  return reviews.map(r => ({ _id: r._id, stars: r.rating, text: r.text, name: displayName(r.name), createdAt: r.createdAt }));
}

module.exports = { MAX_TEXT, validateReview, googleReviewUrl, createReview, hasReview, displayName, featured };
