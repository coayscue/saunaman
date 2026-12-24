const crypto = require("crypto");
const publicRouter = require("express").Router();
const adminRouter = require("express").Router();
const GiftCard = require("../models/GiftCard");
const { stripe, createPaymentIntent } = require("../utils/stripe");
const { sendGiftCardEmails } = require("../utils/email");

const MIN = 25;
const MAX = 2000;
const ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function newCode() {
  const bytes = crypto.randomBytes(8);
  let s = "";
  for (let i = 0; i < 8; i++) s += ALPHABET[bytes[i] % ALPHABET.length];
  return `SAUNA-${s.slice(0, 4)}-${s.slice(4)}`;
}
const clean = (v, n = 200) => (typeof v === "string" ? v.trim().slice(0, n) : "");

publicRouter.post("/create-intent", async (req, res) => {
  try {
    const amount = Math.round(Number(req.body.amount));
    if (!amount || amount < MIN || amount > MAX)
      return res.status(400).json({ error: `Gift cards are $${MIN} to $${MAX}` });
    const intent = await createPaymentIntent(amount);
    res.json({ clientSecret: intent.client_secret });
  } catch (err) {
    res.status(400).json({ error: "Unable to start payment" });
  }
});

publicRouter.post("/", async (req, res) => {
  try {
    const { stripePaymentId } = req.body;
    if (!stripePaymentId) return res.status(400).json({ error: "Missing payment" });
    const existing = await GiftCard.findOne({ stripe_payment_id: stripePaymentId });
    if (existing) return res.json({ code: existing.code, amount: existing.amount });
    const intent = await stripe.paymentIntents.retrieve(stripePaymentId);
    if (intent.status !== "succeeded") return res.status(400).json({ error: "Payment not completed" });
    const amount = intent.amount / 100;
    const purchaserEmail = clean(req.body.email).toLowerCase();
    if (!purchaserEmail) return res.status(400).json({ error: "Email required" });
    let card;
    for (let i = 0; i < 5 && !card; i++) {
      try {
        card = await GiftCard.create({
          code: newCode(), amount, balance: amount,
          purchaser: { name: clean(req.body.name), email: purchaserEmail },
          recipient: { name: clean(req.body.recipientName), email: clean(req.body.recipientEmail).toLowerCase() },
          message: clean(req.body.message, 500),
          stripe_payment_id: stripePaymentId,
        });
      } catch (e) { if (e.code !== 11000 || /stripe_payment_id/.test(e.message)) throw e; }
    }
    await sendGiftCardEmails(card);
    res.status(201).json({ code: card.code, amount: card.amount });
  } catch (err) {
    res.status(400).json({ error: "We got your payment but could not issue the card. Email support@saunaman-sf.com and we'll sort it out." });
  }
});

publicRouter.get("/:code", async (req, res) => {
  const code = clean(req.params.code, 40).toUpperCase();
  const card = await GiftCard.findOne({ code, status: "active" });
  if (!card || card.balance <= 0) return res.status(404).json({ error: "Gift card not found" });
  res.json({ code: card.code, balance: card.balance });
});

adminRouter.get("/", async (req, res) => {
  try { res.json(await GiftCard.find().sort({ createdAt: -1 })); }
  catch (err) { res.status(500).json({ error: err.message }); }
});

adminRouter.post("/:code/redeem", async (req, res) => {
  try {
    const amount = Number(req.body.amount);
    const card = await GiftCard.findOne({ code: clean(req.params.code, 40).toUpperCase() });
    if (!card || !(amount > 0) || amount > card.balance) return res.status(400).json({ error: "Invalid card or amount" });
    card.balance = Math.round((card.balance - amount) * 100) / 100;
    if (card.balance <= 0) card.status = "redeemed";
    await card.save();
    res.json(card);
  } catch (err) { res.status(500).json({ error: err.message }); }
});

module.exports = { publicRouter, adminRouter };
