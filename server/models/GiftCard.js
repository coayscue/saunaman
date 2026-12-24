const mongoose = require('mongoose');
const { v4: uuidv4 } = require('uuid');

const giftCardSchema = new mongoose.Schema({
  _id: { type: String, default: uuidv4 },
  code: { type: String, required: true, unique: true },
  amount: { type: Number, required: true },
  balance: { type: Number, required: true },
  purchaser: { name: String, email: { type: String, required: true } },
  recipient: { name: String, email: String },
  message: { type: String, default: '' },
  stripe_payment_id: { type: String, required: true, unique: true },
  status: { type: String, enum: ['active', 'redeemed', 'void'], default: 'active' },
}, { timestamps: true });

module.exports = mongoose.model('GiftCard', giftCardSchema);
