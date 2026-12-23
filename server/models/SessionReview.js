const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
// A guest's review of a private session, left on the tip page after the session (utils/sessionReviews.js).
// Separate from the older Review model (public-event reviews with photos, keyed by reservation).
// Hidden until the owner approves it in the admin dashboard; approved 5-star reviews may appear on the homepage.
module.exports = mongoose.model('SessionReview', new mongoose.Schema({
  _id: { type: String, default: uuidv4 },
  bookingRequestId: { type: String, ref: 'BookingRequest', required: true, unique: true },
  name: { type: String, required: true },
  rating: { type: Number, required: true, min: 1, max: 5 },
  text: { type: String, default: '' },
  approved: { type: Boolean, default: false },
}, { timestamps: true }));
