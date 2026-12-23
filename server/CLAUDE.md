# server/ — Express + Mongoose API

REST API on port **5001**, backed by local MongoDB `saunaman`. CommonJS. Entry point: [index.js](index.js).

## Request lifecycle (index.js)

`index.js` wires everything in this order: CORS → JSON body parsing → a **request logger** (logs `METHOD url → status (ms)`, dumps the JSON body on 4xx/5xx) → static serving of `/uploads/reviews` → admin auth → routes → a global error handler that returns `{ error }`.

On startup it connects to Mongo, starts the server, and schedules the **review-email job**: `sendPendingReviewEmails()` runs 10s after boot and then every 60 minutes. It finds non-cancelled reservations whose event has ended, emails a review request, and sets `review_email_sent = true`.

## Admin authentication

- Admin tokens are kept in an **in-memory `Set` (`adminTokens`)** — they do **not** survive a server restart, and won't work across multiple instances.
- `POST /api/admin/verify` with `{ path }`: if `path === process.env.ADMIN_PATH`, it returns `{ valid: true, token }` (a UUID) and stores the token.
- Admin routes are protected by `requireAdmin`, which checks the `x-admin-token` request header against the set (403 otherwise).

## Route module pattern

Routes live in [routes/](routes/) and come in two shapes:

1. **Dual-router** (most files): export `{ publicRouter, adminRouter }`. In `index.js` the public router is mounted at the base path, and the admin router is mounted at the **same path** behind `requireAdmin`. Files: `events`, `users`, `reservations`, `donations`, `invoices`.
2. **Single-router**: export one router, mounted public-only. Files: `payments`, `privateBookings`, `reviews`.

**When adding an admin endpoint**, add it to that file's `adminRouter` and confirm `index.js` mounts the admin router for that path behind `requireAdmin`. Every handler uses a `try/catch` returning `res.status(4xx/5xx).json({ error: err.message })`.

## Models ([models/](models/))

All schemas share: `_id` = `{ type: String, default: uuidv4 }`, `{ timestamps: true }`, and **String refs** (e.g. `event: { type: String, ref: 'Event' }`). Money fields are `Number` in dollars.

- **User** — `email` unique; `credits` (Number, used for free public rebookings); `signedWaiver`.
- **Event** — `type: 'public' | 'private'`; `booked` flag; `max_capacity`; `tent_count` (1 or 2); embedded `location { name, address, lat, lng }`; `duration` in minutes.
- **Reservation** — links `event` + `user`; `cancelled`; `review_email_sent`.
- **Payment** — `amount` (dollars), `stripe_payment_id` (or the literal `"credit_used"`), `reservation` ref.
- **Review** — `stars` 1–5, `text`, `photos` (array of filenames in `uploads/reviews/`), one per reservation.
- **Donation**, **Invoice** — straightforward; Invoice has `paid`/`cancelled`/`date_paid` lifecycle.

## Domain rules worth knowing

- **Booking** (`reservations.js POST /`): blocks double-booking; if `usedCredit`, decrement `user.credits` and record a `"credit_used"` payment. Private events flip `booked=true` after the first reservation; public events flip `booked=true` only at `max_capacity`.
- **Cancellation** (`reservations.js POST /:id/cancel`): private events get a **75% Stripe refund** (unless paid by credit); public events grant the user **+1 credit**. `booked` is recomputed accordingly.
- **Private bookings** (`privateBookings.js`, `bookingRequests.js`, `utils/bookingRules.js`): booking *requests* — card authorized (manual capture), owner approves/denies. Hourly pricing with a 2-hour minimum (2–4 h): 1 tent $250/hr, 2 tents $350/hr, computed server-side in `bookingRules.js` (amounts in **cents** on BookingRequest: `sessionAmountCents`, `amountCents` = what the card is authorized for = the session price; checkout takes **no tip** and rejects a non-zero `tipCents`. Requests made before Dec 2026 may still have a checkout tip: `tipCents` > 0 with no `tipPaidAt`, included in `amountCents`). Required event info (`eventInfo`: occasion text 10–1000 chars, occasion type, optional how-heard, group size ≤ 20 for 1 tent / 40 for 2, optional notes). Enforces **36-hour advance** and **no time-slot overlap** (slot locks). **One location per day**: a confirmed private Event or an active request (pending, approving, unexpired checkout) fixes the day's location (`utils/sameDayLocation.js`), used by `/available-locations` and enforced on create. Preset `LOCATIONS` (6 SF waterfront spots, incl. West Bluff Picnic Area) are defined in `privateBookings.js`. Customers can instead send a custom address (`customLocation: { address, lat?, lng? }`, validated in `utils/bookingLocation.js`: address 5–300 chars, coordinates optional but, if sent, inside the SF Bay Area box 37.2–38.2 lat / -123.1 to -121.7 lng); it is stored on `BookingRequest.location` as `{ name: 'Custom address', address, lat, lng }`. Same-day matching treats two places as the same when address/name match or both have coordinates within ~200 m.
- **Post-session tips** (`utils/tips.js`, `routes/tips.js`, `utils/tipEmail.js`): once an approved session has ended, the admin either clicks "Mark complete & send tip link" (`POST /api/private-booking-requests/:id/complete`, emails the customer) or "Copy / share tip link" (`POST .../:id/tip-link`, returns the URL, no email). The existing hourly review email also carries a tip link for untipped private bookings. Links are `/tip/:token` (32 random bytes; only SHA-256 hashes stored in `tipTokens`, each expires after 30 days). The page offers 18% / 20% (default) / 25% of the session subtotal, custom ($1 to 100% of subtotal) or no tip, and pays with a separate **automatic-capture** PaymentIntent (`metadata.kind = 'tip'`). `recordTip` sets `tipCents`, `tipPaidAt`, `tipPaymentIntentId` once (atomic; a racing second payment is refunded) and emails the owner; the Stripe webhook (`payment_intent.succeeded`) is the backstop. `verifyIntent` ignores post-session tips.
- **Session reviews** (`models/SessionReview.js`, `utils/sessionReviews.js`, `routes/sessionReviews.js`): after the tip step (paid or "No tip") the guest rates 1–5 stars with optional text (`POST /api/tips/:token/review`, one per booking, `approved: false`). The owner is emailed every review (1–3 stars flagged as private feedback). 4–5 stars get `googleReviewUrl` back when `GOOGLE_REVIEW_URL` is set. Admin lists them and toggles `approved` (`/api/session-reviews`, admin router); `GET /api/session-reviews/featured` returns approved 5-star reviews with text for the homepage. Separate from the older `Review` model below.
- **Reviews** (`reviews.js`): photo uploads via **multer** to `uploads/reviews/` (≤50MB, jpeg/jpg/png/webp/heic), filenames are UUIDs; one review per reservation.

## Utilities ([utils/](utils/))

- **`stripe.js`** — `createPaymentIntent(amountInDollars)` converts to cents; exports the `stripe` client for refunds.
- **`email.js`** — Resend-based. Sender is `Sauna Man SF <support@saunaman-sf.com>`. Builds RFC `.ics` invites; email links use `APP_URL`.

## Gotchas

- `adminTokens` is in-memory: restarting the dev server logs admins out and breaks any in-flight admin token.
- No request-validation library — handlers check fields manually. Match that style.
- `_id` is a UUID string; don't write code that assumes ObjectId casting/format.
