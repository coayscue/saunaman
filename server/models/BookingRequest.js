const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');
const tipToken = new mongoose.Schema({ hash: { type: String, index: true }, expiresAt: Date }, { _id: false });
module.exports = mongoose.model('BookingRequest', new mongoose.Schema({
  _id: { type: String, default: uuidv4 },
  customer: { name: String, email: String, phone: String },
  start: Date, end: Date, duration: Number, tentCount: Number,
  // Preset spot or a customer's custom address (name 'Custom address'); lat/lng when known.
  location: { name: String, address: String, lat: Number, lng: Number },
  // amountCents is what the card is authorized for. New requests: the session price only.
  // Requests made before Dec 2026 may include a checkout tip (tipCents > 0, no tipPaidAt).
  amountCents: Number, sessionAmountCents: Number, tipCents: { type: Number, default: 0 },
  // Post-session tip, paid separately from the session (utils/tips.js). tipPaidAt marks it paid.
  completedAt: Date, tipLinkSentAt: Date, tipPaidAt: Date, tipPaymentIntentId: String, tipPendingIntentId: String,
  // Only SHA-256 hashes of tip link tokens are stored; each link expires on its own.
  tipTokens: { type: [tipToken], default: undefined },
  eventInfo: { occasionType: String, occasion: String, heardAbout: String, groupSize: Number, notes: String },
  status: { type: String, enum: ['checkout', 'pending', 'approving', 'denying', 'expiring', 'confirmed', 'denied', 'expired'], default: 'checkout', index: true },
  paymentIntentId: String, paymentStatus: String,
  deadline: Date, leaseUntil: Date, leaseOwner: String, lastError: String,
  googleEventId: String, calendarId: String,
  autoApproveTest: { type: Boolean, default: false },
  autoApproved: { type: Boolean, default: false },
  noticeStatus: String, noticeDecision: String,
}, { timestamps: true }));
