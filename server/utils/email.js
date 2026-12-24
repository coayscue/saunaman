const { Resend } = require("resend");

const resend = new Resend(process.env.RESEND_API_KEY);
const SENDER = "Sauna Man SF <support@saunaman-sf.com>";
const APP_URL = process.env.APP_URL || "http://localhost:3000";

function formatICSDate(date) {
  return new Date(date).toISOString().replace(/[-:]/g, "").split(".")[0] + "Z";
}

function buildICS({ uid, summary, description, location, start, durationMinutes }) {
  const dtStart = formatICSDate(start);
  const dtEnd = formatICSDate(new Date(new Date(start).getTime() + durationMinutes * 60000));
  const dtStamp = formatICSDate(new Date());
  const safeDesc = (description || "").replace(/\n/g, "\\n");
  const safeLoc = (location || "").replace(/,/g, "\\,");

  return [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Sauna Man SF//EN",
    "CALSCALE:GREGORIAN",
    "METHOD:REQUEST",
    "BEGIN:VEVENT",
    `UID:${uid}@saunaman-sf.com`,
    `DTSTAMP:${dtStamp}`,
    `DTSTART:${dtStart}`,
    `DTEND:${dtEnd}`,
    `SUMMARY:${summary}`,
    `DESCRIPTION:${safeDesc}`,
    `LOCATION:${safeLoc}`,
    "END:VEVENT",
    "END:VCALENDAR",
  ].join("\r\n");
}

async function sendBookingConfirmation(user, event, reservation) {
  try {
    const cancelUrl = `${APP_URL}/cancel/${reservation._id}`;
    const eventDate = new Date(event.date).toLocaleDateString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    const ics = buildICS({
      uid: reservation._id,
      summary: event.name,
      description: `Sauna Man SF - ${event.type === "public" ? "Public" : "Private"} Session`,
      location: event.location?.address || event.location?.name || "",
      start: event.date,
      durationMinutes: event.duration || 90,
    });

    await resend.emails.send({
      from: SENDER,
      to: user.email,
      subject: `Booking Confirmed - ${event.name}`,
      attachments: [{ filename: "sauna-session.ics", content: Buffer.from(ics).toString("base64") }],
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h1 style="color: #b45309;">🔥 Sauna Man - Booking Confirmed!</h1>
          <p>Hey ${user.name},</p>
          <p>Your reservation has been confirmed!</p>
          <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h2 style="margin-top: 0;">${event.name}</h2>
            <p><strong>Date:</strong> ${eventDate}</p>
            <p><strong>Type:</strong> ${event.type === "public" ? "Public Session" : "Private Session"}</p>
            ${event.location && event.location.name ? `<p><strong>Location:</strong> <a href="https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(event.location.address || event.location.name)}" style="color: #b45309;">${event.location.name}</a></p>` : ""}
          </div>
          <p style="margin-top: 40px;">Need to cancel? <a href="${cancelUrl}" style="color: #dc2626; text-decoration: none;">Cancel Reservation</a></p>
          <p style="color: #666; font-size: 12px; margin-top: 30px;">
            Private event cancellations receive a 75% refund. Public event cancellations receive a credit for future use.
          </p>
        </div>
      `,
    });
    console.log(`Confirmation email sent to ${user.email}`);
  } catch (err) {
    console.error("Email send error:", err);
  }
}

async function sendDonationConfirmation(email, name, amount, kind = "donation") {
  const sponsor = kind === "sponsor";
  try {
    const displayName = name || "Friend";
    await resend.emails.send({
      from: SENDER,
      to: email,
      subject: sponsor ? "Thanks for sponsoring a community sauna" : "Thank You for Your Donation!",
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h1 style="color: #b45309;">🔥 Sauna Man - Thank You!</h1>
          <p>Hey ${displayName},</p>
          <p>${sponsor ? "Thank you for sponsoring a community sauna. Every dollar goes back into the product and into creating more community experiences: more saunas, the legal help to set up in more places, and more warm spots for people to connect." : "Thank you so much for your generous donation!"}</p>
          <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h2 style="margin-top: 0;">${sponsor ? "Sponsorship Received" : "Donation Received"}</h2>
            <p><strong>Amount:</strong> $${amount.toFixed(2)}</p>
          </div>
          <p style="color: #666; font-size: 14px; margin-top: 30px;">
            Your support helps us keep the sauna fires burning. We truly appreciate it!
          </p>
        </div>
      `,
    });
    console.log(`Donation confirmation email sent to ${email}`);
  } catch (err) {
    console.error("Email send error:", err);
  }
}

async function sendPrivateBookingNotification(user, event, location) {
  try {
    const eventDate = new Date(event.date).toLocaleDateString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    const adminUrl = `${APP_URL}${process.env.ADMIN_PATH || '/admin-secret-dashboard-254'}?event=${event._id}`;

    const html = `
      <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
        <h1 style="color: #b45309;">🔥 New Private Booking!</h1>
        <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 20px 0;">
          <h2 style="margin-top: 0;">Booking Details</h2>
          <p><strong>Name:</strong> ${user.name}</p>
          <p><strong>Email:</strong> ${user.email}</p>
          <p><strong>Phone:</strong> ${user.phone || "Not provided"}</p>
          <p><strong>Date:</strong> ${eventDate}</p>
          <p><strong>Duration:</strong> ${event.duration} minutes</p>
          <p><strong>Tents:</strong> ${event.tent_count} (${event.max_capacity} people capacity)</p>
          <p><strong>Location:</strong> ${location.name}</p>
          <p><strong>Address:</strong> ${location.address}</p>
          <p><strong>Price:</strong> $${event.price}</p>
        </div>
        <a href="${adminUrl}" style="display: inline-block; background: #b45309; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 600;">
          View Booking in Admin Dashboard
        </a>
      </div>
    `;

    const ics = buildICS({
      uid: event._id,
      summary: `Private Booking - ${user.name}`,
      description: `${user.name} (${user.email}, ${user.phone || "no phone"}) — ${event.tent_count} tent(s), ${event.duration} min at ${location.name}`,
      location: location.address || location.name,
      start: event.date,
      durationMinutes: event.duration || 120,
    });

    await resend.emails.send({
      from: SENDER,
      to: ["support@saunaman-sf.com", "ajensign@gmail.com"],
      subject: `New Private Booking - ${user.name} - ${eventDate}`,
      attachments: [{ filename: "private-booking.ics", content: Buffer.from(ics).toString("base64") }],
      html,
    });
    console.log("Private booking notification sent to admins");
  } catch (err) {
    console.error("Admin notification email error:", err);
  }
}

async function sendPrivateBookingReceipt(user, event, reservation, location, price) {
  try {
    const cancelUrl = `${APP_URL}/cancel/${reservation._id}`;
    const eventDate = new Date(event.date).toLocaleDateString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

    const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(location.address)}`;
    const staticMapUrl = `https://maps.googleapis.com/maps/api/staticmap?center=${location.lat},${location.lng}&zoom=15&size=600x300&maptype=roadmap&markers=color:red%7C${location.lat},${location.lng}&key=${process.env.GOOGLE_MAPS_API_KEY || ""}`;

    const ics = buildICS({
      uid: reservation._id,
      summary: "Private Sauna Session - Sauna Man SF",
      description: `Private sauna booking at ${location.name}. ${event.tent_count} tent(s), up to ${event.max_capacity} people.`,
      location: location.address || location.name,
      start: event.date,
      durationMinutes: event.duration || 120,
    });

    await resend.emails.send({
      from: SENDER,
      to: user.email,
      subject: `Receipt - Private Sauna Booking - ${eventDate}`,
      attachments: [{ filename: "sauna-session.ics", content: Buffer.from(ics).toString("base64") }],
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h1 style="color: #b45309;">🔥 Sauna Man - Booking Receipt</h1>
          <p>Hey ${user.name},</p>
          <p>Thank you for your booking! Here are your details:</p>

          <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h2 style="margin-top: 0;">Private Sauna Session</h2>
            <p><strong>Date:</strong> ${eventDate}</p>
            <p><strong>Duration:</strong> 2 hours</p>
            <p><strong>Tents:</strong> ${event.tent_count} (up to ${event.max_capacity} people)</p>
            <p><strong>Amount Paid:</strong> $${price.toFixed(2)}</p>
          </div>

          <div style="margin: 20px 0;">
            <h3>What's Included:</h3>
            <ul>
              <li>Private sauna tent set up near the water</li>
            </ul>
          </div>

          <div style="margin: 20px 0;">
            <h3>Location: ${location.name}</h3>
            <p>${location.address}</p>
            ${process.env.GOOGLE_MAPS_API_KEY ? `<img src="${staticMapUrl}" alt="Map of ${location.name}" style="width: 100%; border-radius: 8px; margin: 10px 0;" />` : ""}
            <a href="${mapsUrl}" style="display: inline-block; background: #4285F4; color: white; padding: 12px 24px; border-radius: 8px; text-decoration: none; font-weight: 600; margin-top: 10px;">
              📍 Open in Google Maps
            </a>
          </div>

          <p style="margin-top: 40px;">Need to cancel? <a href="${cancelUrl}" style="color: #dc2626; text-decoration: none;">Cancel Reservation</a></p>
          <p style="color: #666; font-size: 12px; margin-top: 30px;">
            Private event cancellations receive a 75% refund.
          </p>
        </div>
      `,
    });
    console.log(`Private booking receipt sent to ${user.email}`);
  } catch (err) {
    console.error("Receipt email error:", err);
  }
}

// tipUrl (optional): a post-session tip link for private bookings (utils/tips.js).
async function sendReviewRequest(user, event, reservation, tipUrl) {
  try {
    const reviewUrl = `${APP_URL}/review/${reservation._id}`;
    const eventDate = new Date(event.date).toLocaleDateString("en-US", {
      weekday: "long",
      year: "numeric",
      month: "long",
      day: "numeric",
    });

    await resend.emails.send({
      from: SENDER,
      to: user.email,
      subject: `How was your Sauna Man experience? - ${eventDate}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h1 style="color: #b45309;">🔥 Sauna Man - We'd Love Your Feedback!</h1>
          <p>Hey ${user.name},</p>
          <p>We hope you had an amazing time at your recent sauna session!</p>

          <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h2 style="margin-top: 0;">${event.name}</h2>
            <p><strong>Date:</strong> ${eventDate}</p>
          </div>

          <p>Would you mind taking a moment to share your experience? Your review helps others discover Sauna Man and helps us improve!</p>
          <p>You can also upload photos from your session.</p>

          <a href="${reviewUrl}" style="display: inline-block; background: #FF4F00; color: white; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 1.1rem; margin: 20px 0;">
            Leave a Review
          </a>
          ${tipUrl ? require("./tipEmail").tipLinkHtml(tipUrl) : ""}

          <p style="color: #666; font-size: 12px; margin-top: 30px;">
            Thank you for choosing Sauna Man!
          </p>
        </div>
      `,
    });
    console.log(`Review request email sent to ${user.email}`);
  } catch (err) {
    console.error("Review request email error:", err);
  }
}

async function sendInvoiceCreated(user, invoice) {
  try {
    const payUrl = `${APP_URL}/invoice/${invoice._id}`;
    await resend.emails.send({
      from: SENDER,
      to: user.email,
      subject: `Invoice from Sauna Man - $${invoice.amount.toFixed(2)}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h1 style="color: #b45309;">Sauna Man - Invoice</h1>
          <p>Hey ${user.name},</p>
          <p>You have a new invoice from Sauna Man.</p>
          <div style="background: #fef3c7; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h2 style="margin-top: 0;">Invoice Details</h2>
            <p><strong>Amount Due:</strong> $${invoice.amount.toFixed(2)}</p>
            <p><strong>Date:</strong> ${new Date(invoice.date_created).toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</p>
          </div>
          <a href="${payUrl}" style="display: inline-block; background: #FF4F00; color: white; padding: 14px 32px; border-radius: 8px; text-decoration: none; font-weight: 600; font-size: 1.1rem; margin: 20px 0;">
            Pay Invoice
          </a>
          <p style="color: #666; font-size: 12px; margin-top: 30px;">
            If you have any questions about this invoice, please contact us at support@saunaman-sf.com.
          </p>
        </div>
      `,
    });
    console.log(`Invoice email sent to ${user.email}`);
  } catch (err) {
    console.error("Invoice email error:", err);
  }
}

async function sendInvoicePaid(user, invoice) {
  try {
    await resend.emails.send({
      from: SENDER,
      to: user.email,
      subject: `Payment Received - Invoice $${invoice.amount.toFixed(2)}`,
      html: `
        <div style="font-family: Arial, sans-serif; max-width: 600px; margin: 0 auto;">
          <h1 style="color: #b45309;">Sauna Man - Payment Received</h1>
          <p>Hey ${user.name},</p>
          <p>Thank you for your payment! Your invoice has been paid.</p>
          <div style="background: #d1fae5; padding: 20px; border-radius: 8px; margin: 20px 0;">
            <h2 style="margin-top: 0; color: #059669;">Paid</h2>
            <p><strong>Amount:</strong> $${invoice.amount.toFixed(2)}</p>
            <p><strong>Date Paid:</strong> ${new Date(invoice.date_paid).toLocaleDateString("en-US", { weekday: "long", year: "numeric", month: "long", day: "numeric" })}</p>
          </div>
          <p style="color: #666; font-size: 14px; margin-top: 30px;">
            Thank you for your business!
          </p>
        </div>
      `,
    });
    console.log(`Invoice paid email sent to ${user.email}`);
  } catch (err) {
    console.error("Invoice paid email error:", err);
  }
}

const escHtml = s => String(s || "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
async function sendGiftCardEmails(card) {
  const amount = `$${Number(card.amount).toFixed(2)}`;
  const from = escHtml(card.purchaser.name || "Someone");
  const box = `<div style="background:#f3f4f6;padding:20px;border-radius:8px;margin:20px 0;text-align:center;">
    <p style="margin:0;color:#666;">Sauna Man gift card</p>
    <p style="font-size:28px;font-weight:bold;margin:8px 0;">${amount}</p>
    <p style="font-size:20px;letter-spacing:2px;margin:0;"><strong>${escHtml(card.code)}</strong></p></div>
    <p>Book a private session at <a href="https://www.saunaman-sf.com">saunaman-sf.com</a> and enter the code in the booking form. We'll apply it before your card is charged. It never expires.</p>`;
  const note = card.message ? `<blockquote style="border-left:3px solid #ccc;margin:16px 0;padding-left:12px;color:#444;">${escHtml(card.message)}</blockquote>` : "";
  try {
    if (card.recipient && card.recipient.email) {
      await resend.emails.send({ from: SENDER, to: card.recipient.email, subject: `${card.purchaser.name || "Someone"} sent you a Sauna Man gift card`,
        html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;"><p>Hey ${escHtml(card.recipient.name || "there")},</p><p>${from} sent you a sauna and cold plunge session.</p>${note}${box}</div>` });
    }
    await resend.emails.send({ from: SENDER, to: card.purchaser.email, subject: `Your ${amount} Sauna Man gift card`,
      html: `<div style="font-family:Arial,sans-serif;max-width:600px;margin:0 auto;"><p>Thanks${card.purchaser.name ? `, ${escHtml(card.purchaser.name)}` : ""}!</p><p>${card.recipient && card.recipient.email ? `We emailed the gift card to ${escHtml(card.recipient.email)}. Here's a copy for you.` : "Here's your gift card. Forward it or print it."}</p>${note}${box}</div>` });
  } catch (err) { console.error("Gift card email error:", err); }
}

module.exports = { sendGiftCardEmails, sendBookingConfirmation, sendDonationConfirmation, sendPrivateBookingNotification, sendPrivateBookingReceipt, sendReviewRequest, sendInvoiceCreated, sendInvoicePaid };
