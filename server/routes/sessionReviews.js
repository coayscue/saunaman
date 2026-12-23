// Private-session reviews (models/SessionReview). Public: approved 5-star reviews for the homepage.
// Admin: list all and approve or hide each one. Guests create them from the tip page (routes/tips.js).
const publicRouter = require('express').Router();
const adminRouter = require('express').Router();
const SessionReview = require('../models/SessionReview');
const { featured } = require('../utils/sessionReviews');

publicRouter.get('/featured', async (req, res) => {
  try { res.json(await featured()); }
  catch { res.status(503).json({ error: 'Unable to load reviews' }); }
});

adminRouter.get('/', async (req, res) => {
  try { res.json(await SessionReview.find().sort({ createdAt: -1 }).limit(200).lean()); }
  catch { res.status(503).json({ error: 'Unable to load reviews' }); }
});

adminRouter.patch('/:id', async (req, res) => {
  try {
    if (typeof req.body?.approved !== 'boolean') return res.status(400).json({ error: 'approved must be true or false' });
    const review = await SessionReview.findOneAndUpdate({ _id: req.params.id }, { $set: { approved: req.body.approved } }, { new: true });
    if (!review) return res.status(404).json({ error: 'Review not found' });
    res.json(review);
  } catch { res.status(503).json({ error: 'Unable to update the review' }); }
});

module.exports = { publicRouter, adminRouter };
