const { DateTime } = require('luxon');

// The crew sets up at one place per day. A day's location is set by its confirmed
// private event, otherwise by the earliest active booking request on that day.
function dayBounds(date) {
  const day = DateTime.fromJSDate(new Date(date), { zone: 'America/Los_Angeles' }).startOf('day');
  return { dayStart: day.toJSDate(), dayEnd: day.endOf('day').toJSDate() };
}
function locationKey(location) {
  return String(location?.address || location?.name || '').trim().toLowerCase().replace(/\s+/g, ' ');
}
function plain(location) {
  return { name: location.name, address: location.address, ...(location.lat != null ? { lat: location.lat, lng: location.lng } : {}) };
}
function sameLocation(a, b) {
  return !!locationKey(a) && locationKey(a) === locationKey(b);
}
// Requests still holding (or about to hold) a slot: awaiting decision, being approved,
// or in checkout with an unexpired hold.
function activeRequestFilter(now = new Date()) {
  return { $or: [{ status: { $in: ['pending', 'approving'] } }, { status: 'checkout', deadline: { $gt: now } }] };
}
function createSameDayRule({ Event, Request }) {
  async function dayLocation(date, now = new Date()) {
    const { dayStart, dayEnd } = dayBounds(date);
    const event = await Event.findOne({ type: 'private', booked: true, date: { $gte: dayStart, $lte: dayEnd } }, null, { sort: { date: 1 } });
    if (locationKey(event?.location)) return plain(event.location);
    const request = await Request.findOne({ start: { $gte: dayStart, $lte: dayEnd }, ...activeRequestFilter(now) }, null, { sort: { createdAt: 1, _id: 1 } });
    return locationKey(request?.location) ? plain(request.location) : null;
  }
  // Returns the conflicting day location, or null when `location` is allowed on that day.
  async function conflictFor(date, location, now = new Date()) {
    const locked = await dayLocation(date, now);
    return locked && !sameLocation(locked, location) ? locked : null;
  }
  return { dayLocation, conflictFor };
}
module.exports = { dayBounds, locationKey, sameLocation, activeRequestFilter, createSameDayRule };
