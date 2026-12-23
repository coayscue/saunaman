// Emails for post-session tips: the customer's thank-you with a tip link, and the owner's
// notice when a tip is paid. Same Resend sender and style as bookingRequestEmail.js.
const { Resend } = require('resend');
const { locationHtml } = require('./bookingRequestEmail');

const SENDER = 'Sauna Man SF <support@saunaman-sf.com>';
const OWNER = 'support@saunaman-sf.com';
const escape = value => String(value ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = cents => `$${(cents / 100).toFixed(2)}`;
const firstName = request => String(request.customer?.name || '').trim().split(/\s+/)[0] || 'there';
const sessionDate = (request, event) => new Date(event?.date || request.start).toLocaleDateString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'long', month: 'long', day: 'numeric' });

// The tip button and copy shared by the tip-link email and the post-session review email.
function tipLinkHtml(url) {
  return `<p>If you'd like to thank the crew, you can leave an optional tip. It goes straight to the people who stoked the fire and hauled the tents.</p>
<p><a href="${escape(url)}" style="display: inline-block; background: #1d1d1f; color: #fff; padding: 12px 24px; border-radius: 999px; text-decoration: none; font-weight: 600;">Leave a tip for the crew</a></p>
<p style="color: #666; font-size: 12px;">Tipping is completely optional. This link works for 30 days.</p>`;
}

async function sendTipLink(request, url, { event, id } = {}) {
  const client = new Resend(process.env.RESEND_API_KEY);
  const html = `<div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
<p>Hey ${escape(firstName(request))},</p>
<p>Thank you for spending ${escape(sessionDate(request, event))} with us on the water. We hope you left warm, salty and smiling.</p>
${tipLinkHtml(url)}
<p>See you at the next sauna,<br>The Sauna Man crew</p>
</div>`;
  const result = await client.emails.send({ from: SENDER, to: [request.customer.email], subject: 'Thank you from Sauna Man', html }, { idempotencyKey: `${request._id}-tip-link-${id || Date.now()}` });
  if (result?.error) throw new Error('Tip link email delivery failed');
}

async function notifyTipPaid(request) {
  const client = new Resend(process.env.RESEND_API_KEY);
  const date = new Date(request.start).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' });
  const html = `<p><strong>${escape(request.customer.name)}</strong> left a ${money(request.tipCents)} tip for their private session.</p>
<p>${escape(date)} (San Francisco time), ${escape(request.duration)} hours, ${escape(request.tentCount)} tent${request.tentCount === 2 ? 's' : ''}</p>${locationHtml(request.location)}
<p>Session subtotal: ${money(request.sessionAmountCents ?? request.amountCents)}<br>Tip: ${money(request.tipCents)}<br>Stripe payment: ${escape(request.tipPaymentIntentId)}</p>`;
  const result = await client.emails.send({ from: SENDER, to: [OWNER], subject: `Tip received — ${money(request.tipCents)} from ${request.customer.name}`, html }, { idempotencyKey: `${request._id}-tip-paid` });
  if (result?.error) throw new Error('Tip notification email delivery failed');
}

// Every new session review reaches the owner. 1–3 stars are flagged as private feedback:
// those guests are not sent to Google.
async function notifyReview(review, request) {
  const client = new Resend(process.env.RESEND_API_KEY);
  const stars = '★'.repeat(review.rating) + '☆'.repeat(5 - review.rating);
  const low = review.rating <= 3;
  const date = new Date(request.start).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' });
  const html = `<p>${low ? '<strong>Private feedback</strong> (not sent to Google). ' : ''}${escape(review.name)} rated their private session <strong>${review.rating}/5</strong> ${stars}</p>
<p>${review.text ? escape(review.text).replace(/\n/g, '<br>') : '<em>No written review.</em>'}</p>
<p>Session: ${escape(date)} (San Francisco time) · ${escape(request.customer?.email)} · ${escape(request.customer?.phone)}</p>
<p>Approve it in the admin dashboard to show it on the site.</p>`;
  const subject = low ? `Private feedback — ${review.rating}/5 from ${review.name}` : `New ${review.rating}-star review from ${review.name}`;
  const result = await client.emails.send({ from: SENDER, to: [OWNER], subject, html }, { idempotencyKey: `${review._id}-review` });
  if (result?.error) throw new Error('Review notification email delivery failed');
}

module.exports = { sendTipLink, notifyTipPaid, notifyReview, tipLinkHtml };
