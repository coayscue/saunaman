const { DateTime } = require("luxon");
const { busy: googleBusy } = require("../utils/googleCalendar");
const router = require("express").Router();
const Event = require("../models/Event");
const { createSameDayRule, locationKey } = require("../utils/sameDayLocation");
const sameDayRule = () => createSameDayRule({ Event, Request: require("../models/BookingRequest") });
// Preset private-session spots (6 SF locations near water). Customers can also enter a
// custom Bay Area address; see utils/bookingLocation.js.
const LOCATIONS = [
  {
    id: "baker-beach",
    name: "Baker Beach",
    address: "Baker Beach, San Francisco, CA 94129",
    lat: 37.7936,
    lng: -122.4835,
  },
  {
    id: "ocean-beach",
    name: "Ocean Beach",
    address: "Ocean Beach, San Francisco, CA 94122",
    lat: 37.776163,
    lng: -122.511923,
  },
  {
    id: "aquatic-park",
    name: "Aquatic Park",
    address: "Aquatic Park, San Francisco, CA 94109",
    lat: 37.807,
    lng: -122.422,
  },
  {
    id: "crissy-field",
    name: "Crissy Field",
    address: "Crissy Field, San Francisco, CA 94129",
    lat: 37.806639,
    lng: -122.448406,
  },
  {
    id: "china-beach",
    name: "China Beach",
    address: "China Beach, San Francisco, CA 94121",
    lat: 37.7878,
    lng: -122.491,
  },
  {
    id: "west-bluff",
    name: "West Bluff Picnic Area",
    address: "West Bluff Picnic Area, Marine Dr, Presidio, San Francisco, CA 94129",
    lat: 37.8068063,
    lng: -122.4693364,
  },
];

// GET locations
router.get("/locations", (req, res) => {
  res.json(LOCATIONS);
});

// GET available locations for a specific date.
// One location per day: a confirmed private event or an active booking request
// (pending, approving, or an unexpired checkout hold) fixes that day's location.
router.get("/available-locations", async (req, res) => {
  try {
    const { date } = req.query;
    if (!date) return res.status(400).json({ error: "Date is required" });

    const day = DateTime.fromISO(date, { zone: "America/Los_Angeles" }).startOf("day");
    if (!day.isValid) return res.status(400).json({ error: "Invalid date" });

    const locked = await sameDayRule().dayLocation(day.toJSDate());
    if (!locked) return res.json(LOCATIONS);
    // Match presets by name/address only, so a custom pin near a preset still shows its own address.
    const preset = LOCATIONS.find((l) => locationKey(l) === locationKey(locked) || l.name.toLowerCase() === String(locked.name || '').trim().toLowerCase());
    // A custom spot already booked that day is returned flagged so the client sends it as a custom location.
    res.json([preset ? { ...preset, locked: true } : { id: "custom", ...locked, custom: true, locked: true }]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

router.get('/availability',async(req,res)=>{
  const start=new Date(req.query.start),end=new Date(req.query.end),duration=Number(req.query.duration);
  if(!Number.isFinite(+start)||!Number.isFinite(+end)||end<=start||end-start>45*86400000||![2,3,4].includes(duration))return res.status(400).json({error:'Invalid availability range or duration'});
  try {const slots=await require('../utils/availability').availableSlots(start,end,duration);res.set('Cache-Control','no-store');res.json({slots,timeZone:'America/Los_Angeles'});}
  catch {res.status(503).json({error:'Availability temporarily unavailable. Please refresh to retry.'});}
});

// GET booked time slots for a date range
router.get("/booked-slots", async (req, res) => {
  try {
    const { start, end } = req.query;
    if (!start || !end)
      return res.status(400).json({ error: "Start and end dates required" });

    const from = new Date(start), to = new Date(end);
    if (!Number.isFinite(from.getTime()) || !Number.isFinite(to.getTime()) || to <= from || to - from > 45 * 86400000) return res.status(400).json({ error: "Invalid availability range" });
    const [external, events] = await Promise.all([
      googleBusy(from, to),
      Event.find({ type: "private", booked: true, date: { $lt: to }, $expr: { $gt: [{ $add: ["$date", { $multiply: [{ $ifNull: ["$duration", 120] }, 60000] }] }, from] } }).select("date duration location"),
    ]);
    res.set("Cache-Control", "no-store");
    const locks = await require('../models/BookingSlotLock').find({ date: { $gte: from, $lt: to } });
    res.json([...events.map(e => e.toObject()), ...external, ...locks.map(lock => ({ date: lock.date, duration: 60 }))]);
  } catch {
    res.status(503).json({ error: "Availability temporarily unavailable. Please try again." });
  }
});

// Old clients must refresh instead of bypassing request approval.
router.post('/create-intent', (req, res) => res.status(410).json({ error: 'Refresh the page to use booking requests' }));
router.post('/book', (req, res) => res.status(410).json({ error: 'Refresh the page to use booking requests' }));
module.exports = router;
module.exports.LOCATIONS = LOCATIONS;
