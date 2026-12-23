const { Resend } = require('resend');
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
// Customer-entered addresses are labelled as such and linked to the exact pin when we have one.
function locationHtml(location = {}) {
  const pinned = Number.isFinite(location.lat) && Number.isFinite(location.lng);
  const maps = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(pinned ? `${location.lat},${location.lng}` : location.address || location.name || '')}`;
  const label = location.name === 'Custom address' ? `<strong>Custom address:</strong> ${escape(location.address)}` : `${escape(location.name)} — ${escape(location.address)}`;
  return `<p>${label} (<a href="${escape(maps)}">map</a>)</p>`;
}
async function notify(request) {
  const stage = request.status;
  if (!['pending','confirmed','denied','expired'].includes(stage)) return;
  const client = new Resend(process.env.RESEND_API_KEY);
  const date = new Date(request.start).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' });
  const review = `${process.env.APP_URL || 'http://localhost:3000'}${process.env.ADMIN_PATH || '/admin-secret-dashboard-254'}?request=${encodeURIComponent(request._id)}`;
  const money = cents => `$${(cents / 100).toFixed(2)}`;
  const session = request.sessionAmountCents ?? request.amountCents, tip = request.tipCents || 0;
  const tents = `${escape(request.tentCount)} tent${request.tentCount === 2 ? 's' : ''}`;
  // Older requests may include a tip taken at checkout; new requests are the session price only
  // (tips are offered after the session, see tipEmail.js).
  const checkoutTip = request.tipPaidAt ? 0 : tip;
  const amounts = checkoutTip ? `<p>Session subtotal: ${money(session)}<br>Tip: ${money(checkoutTip)}<br><strong>Total: ${money(request.amountCents)}</strong></p>` : `<p><strong>Total: ${money(request.amountCents)}</strong></p>`;
  const details = `<p>${escape(date)} (San Francisco time), ${escape(request.duration)} hours, ${tents}</p>${locationHtml(request.location)}<p>${escape(request.customer.name)} | ${escape(request.customer.email)} | ${escape(request.customer.phone)}</p>${amounts}`;
  const info = request.eventInfo || {};
  // The owner sees the customer's event details so they can judge the request before approving.
  const eventDetails = info.occasion ? `<h3>About the event</h3><p><strong>Occasion:</strong> ${escape(info.occasionType)}<br><strong>Group size:</strong> ${escape(info.groupSize)} people${info.heardAbout ? `<br><strong>Heard about us:</strong> ${escape(info.heardAbout)}` : ''}</p><p><strong>What's the occasion?</strong><br>${escape(info.occasion).replace(/\n/g, '<br>')}</p>${info.notes ? `<p><strong>Anything else:</strong><br>${escape(info.notes).replace(/\n/g, '<br>')}</p>` : ''}` : '';
  if (stage === 'pending') {
    const result = await client.emails.send({ from: 'Sauna Man SF <support@saunaman-sf.com>', to: ['support@saunaman-sf.com'], subject: `Booking request — ${date}`, html: `${details}${eventDetails}<p>Respond by ${escape(request.deadline.toLocaleString('en-US', {timeZone:'America/Los_Angeles'}))} San Francisco time.</p><a href="${escape(review)}">Review request: approve or deny</a>` }, { idempotencyKey: `${request._id}-admin-pending` });
    if (result.error) throw new Error('Admin email delivery failed');
  }
  const message = stage === 'pending' ? 'Your timeslot and booking is under review we will get back to you shortly' : stage === 'confirmed' ? 'Your booking is confirmed and payment has been collected. Tipping the crew is optional; we will email you a link after your session if you would like to.' : `Your booking request was ${stage}. Your payment authorization has been released, or any captured payment has been fully refunded. Your bank may take time to reflect this.`;
  const result = await client.emails.send({ from: 'Sauna Man SF <support@saunaman-sf.com>', to: [request.customer.email], subject: `Saunaman booking: ${stage}`, html: `<p>${escape(message)}</p>${details}${stage === 'confirmed' ? `<p><a href="${escape(`${process.env.APP_URL || 'http://localhost:3000'}/cancel/${request._id}`)}">View cancellation options</a></p>` : ''}` }, { idempotencyKey: `${request._id}-customer-${stage}` });
  if (result.error) throw new Error('Customer email delivery failed');
}
module.exports = { notify, locationHtml };
