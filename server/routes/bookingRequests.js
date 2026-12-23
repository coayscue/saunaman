const router = require('express').Router();
const Request = require('../models/BookingRequest');
const Lock = require('../models/BookingSlotLock');
const { stripe } = require('../utils/stripe');
const { validateBooking } = require('../utils/bookingRules');
const service = require('../utils/bookingRequests');
const { createSameDayRule } = require('../utils/sameDayLocation');
const { resolveLocation } = require('../utils/bookingLocation');
const tips = require('../utils/tips');
const sameDayMessage = 'We already have a session at another location that day. Pick the same location or another date.';
module.exports = requireAdmin => {
  router.post('/', async (req, res) => {
    let request;
    try {
      let details;
      try { details = validateBooking(req.body); }
      catch (e) { return res.status(400).json({ error: e.validation ? e.message : 'Check your booking details and try again.' }); }
      if (!await require('../utils/availability').isAllowed(details.start,details.end)) return res.status(409).json({error:'This time is outside current availability. Choose another slot.'});
      const { LOCATIONS } = require('./privateBookings');
      let location;
      try { location = resolveLocation(req.body, LOCATIONS); }
      catch (e) { return res.status(400).json({ error: e.validation ? e.message : 'Valid location required' }); }
      const rule = createSameDayRule({ Event: require('../models/Event'), Request });
      if (await rule.conflictFor(details.start, location)) return res.status(409).json({ error: sameDayMessage });
      request = await Request.create({ ...details, autoApproveTest: process.env.STRIPE_AUTO_APPROVE_TEST_BOOKINGS === 'true' && process.env.NODE_ENV !== 'production', customer: { name: req.body.name.trim(), email: req.body.email.trim().toLowerCase(), phone: req.body.phone.trim() }, location, duration: req.body.duration, tentCount: req.body.tentCount, deadline: new Date(Date.now()+15*60000) });
      // Re-check after insert: if two requests for different places race, the earliest one keeps the day.
      if (await rule.conflictFor(details.start, location)) { const error = new Error(sameDayMessage); error.status = 409; throw error; }
      await service.acquire(request);
      if (await service.localConflict(request) || (await require('../utils/googleCalendar').busy(request.start, request.end)).length) throw new Error('This time is unavailable');
      const intent = await service.intentFor(request);
      res.status(201).json({ requestId: request._id, clientSecret: intent.client_secret });
    } catch (e) {
      if (request) {
        request.status = 'expiring';
        // No card was ever presented for this request, so skip the "request expired" customer email.
        if (!request.paymentIntentId) request.noticeStatus = 'expired';
        await request.save();
        // Worker reconciles any possibly-created intent before releasing locks.
      }
      res.status(e.status || 400).json({ error: e.status ? e.message : 'Unable to request this time. Check details and availability, then try again.' });
    }
  });
  // Lets the customer step back from the card form (e.g. to edit their details) without the
  // abandoned checkout holding their own slot for 15 minutes. Proof of ownership is the
  // PaymentIntent client secret, which only the browser that created the request has.
  router.post('/:id/abandon', async (req, res) => {
    try {
      const request = await Request.findOne({ _id: req.params.id, status: 'checkout' });
      if (!request?.paymentIntentId || typeof req.body.clientSecret !== 'string') return res.status(404).json({ error: 'Request not found' });
      const intent = await stripe.paymentIntents.retrieve(request.paymentIntentId);
      if (intent.client_secret !== req.body.clientSecret) return res.status(404).json({ error: 'Request not found' });
      if (!['requires_payment_method', 'requires_confirmation'].includes(intent.status)) return res.status(409).json({ error: 'Payment is already in progress for this request.' });
      const updated = await Request.findOneAndUpdate({ _id: request._id, status: 'checkout' }, { $set: { status: 'expiring', noticeStatus: 'expired' } }, { new: true });
      if (updated) await service.processRequest(updated._id);
      res.json({ status: 'released' });
    } catch { res.status(503).json({ error: 'Unable to release this request. It will expire automatically within 15 minutes.' }); }
  });
  router.post('/:id/submitted', async (req, res) => {
    try {
      const request = await Request.findOne({ _id: req.params.id, paymentIntentId: req.body.paymentIntentId });
      if (!request) return res.status(404).json({ error: 'Request not found' });
      await service.processRequest(request._id);
      const updated = await Request.findById(request._id);
      if (updated.status === 'checkout') {
        // Another worker may hold the lease; verify authorization without overwriting its state.
        const intent = await service.intentFor(updated);
        if (intent.status === 'requires_capture') return res.status(202).json({ status: 'pending' });
      }
      if (!['pending','approving','confirmed'].includes(updated.status)) return res.status(409).json({ error: 'Payment authorization is incomplete or the request has expired. Check status before retrying.' });
      res.json({ status: updated.status });
    } catch { res.status(503).json({ error: 'Unable to verify authorization. Your request will be reconciled automatically.' }); }
  });
  router.get('/', requireAdmin, async (req, res) => {
    try {
      const requests = await Request.find().sort({ createdAt: -1 }).limit(200).lean();
      const events = await require('../models/Event').find({ _id: { $in: requests.map(r => r._id) } }).select('cancellationState deletedAt date duration location').lean();
      const byId = new Map(events.map(e => [e._id, e]));
      res.json(requests.map(tips.adminView).map(request => ({ ...request, ...(byId.get(request._id) ? {start:byId.get(request._id).date, duration:byId.get(request._id).duration / 60, location:byId.get(request._id).location || {name:'',address:''}} : {}), eventCancellationState: byId.get(request._id)?.cancellationState, eventDeleted: !!byId.get(request._id)?.deletedAt })));
    }
    catch { res.status(503).json({ error: 'Unable to load requests' }); }
  });
  // After the session: mark it complete and email the customer a link to leave an optional tip.
  router.post('/:id/complete', requireAdmin, async (req, res) => {
    try {
      const updated = await tips.markCompleteAndSendLink(req.params.id);
      res.json(tips.adminView(typeof updated.toObject === 'function' ? updated.toObject() : { ...updated }));
    }
    catch (e) { res.status(e.status || 503).json({ error: e.status ? e.message : 'Unable to send the tip link. Check the email configuration and try again.' }); }
  });
  // A fresh tip link for the owner to copy or share by text (no email is sent).
  router.post('/:id/tip-link', requireAdmin, async (req, res) => {
    try { res.json(await tips.tipLinkForAdmin(req.params.id)); }
    catch (e) { res.status(e.status || 503).json({ error: e.status ? e.message : 'Unable to create a tip link. Try again.' }); }
  });
  router.post('/:id/:decision', requireAdmin, async (req, res) => {
    const target = { approve: 'approving', deny: 'denying' }[req.params.decision];
    if (!target) return res.status(400).json({ error: 'Unknown decision' });
    try {
      const request = await Request.findOneAndUpdate({ _id: req.params.id, status: 'pending', deadline: { $gt: new Date() }, $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: null }, { leaseUntil: { $lt: new Date() } }] }, { $set: { status: target } }, { new: true });
      if (!request) return res.status(409).json({ error: 'Request expired, already decided, or processing. Refresh and try again.' });
      await service.processRequest(request._id);
      res.json(await Request.findById(request._id));
    } catch { res.status(503).json({ error: 'Decision processing will be retried. Refresh status before trying again.' }); }
  });
  return router;
};
module.exports.webhook = async (req, res) => {
  if (!process.env.STRIPE_WEBHOOK_SECRET) return res.status(503).send('Webhook not configured');
  let event;
  try { event = stripe.webhooks.constructEvent(req.body, req.headers['stripe-signature'], process.env.STRIPE_WEBHOOK_SECRET); }
  catch { return res.status(400).send('Invalid signature'); }
  try {
    const intent = event.data.object;
    if (event.type.startsWith('payment_intent.') && intent.metadata?.kind === 'tip') {
      // Backstop for post-session tips: records the tip if the customer closed the page after paying.
      if (event.type === 'payment_intent.succeeded') await tips.recordTip(intent);
    } else if (event.type.startsWith('payment_intent.') && intent.metadata?.bookingRequestId) {
      const request = await Request.findOne({ _id: intent.metadata.bookingRequestId, paymentIntentId: intent.id });
      if (request) await service.processRequest(request._id);
    }
    res.json({ received: true });
  } catch { res.status(503).send('Retry webhook'); }
};
