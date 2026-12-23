// Public tip page API: /api/tips/:token. The token comes from the tip link emailed after a session.
const router = require('express').Router();
const tips = require('../utils/tips');
const sessionReviews = require('../utils/sessionReviews');

function fail(res, e, fallback) {
  res.status(e.status || 503).json({ error: e.status ? e.message : fallback });
}

router.get('/:token', async (req, res) => {
  try {
    const request = await tips.findByToken(req.params.token);
    res.set('Cache-Control', 'no-store');
    res.json(await tips.publicView(request));
  } catch (e) { fail(res, e, 'Unable to load this tip link. Please try again in a moment.'); }
});

// Body: { percent: 15 | 18 | 20 } or { customCents }. Returns the PaymentIntent client secret.
router.post('/:token/intent', async (req, res) => {
  try {
    const request = await tips.findByToken(req.params.token);
    const body = req.body || {};
    res.json(await tips.tipIntent(request, { percent: body.percent, customCents: body.customCents }));
  } catch (e) { fail(res, e, 'Unable to start the payment. Please try again.'); }
});

// Body: { paymentIntentId }. Records the tip once Stripe reports the payment succeeded.
router.post('/:token/confirm', async (req, res) => {
  try {
    const request = await tips.findByToken(req.params.token, { allowExpired: true });
    const updated = await tips.confirmTip(request, req.body?.paymentIntentId);
    res.json({ tipped: true, tipCents: updated.tipCents, tipPaidAt: updated.tipPaidAt });
  } catch (e) { fail(res, e, 'We could not confirm your tip yet. If you were charged, it will be recorded automatically.'); }
});

// Body: { rating: 1-5, text }. Offered after the tip is paid or the guest chooses no tip; one per booking.
// Returns googleReviewUrl for 4–5 stars when GOOGLE_REVIEW_URL is set, otherwise null.
router.post('/:token/review', async (req, res) => {
  try {
    const request = await tips.findByToken(req.params.token);
    const { review, googleReviewUrl } = await sessionReviews.createReview(request, req.body || {});
    res.status(201).json({ rating: review.rating, text: review.text, googleReviewUrl });
  } catch (e) { fail(res, e, 'Unable to save your review. Please try again.'); }
});

module.exports = router;
