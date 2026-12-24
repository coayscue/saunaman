// Address suggestions for the booking form, from Photon (OpenStreetMap, free, built for
// search-as-you-type). Limited to the SF Bay Area. Never fails the page: errors return [].
const express = require('express');
const router = express.Router();

const BBOX = '-123.1,37.2,-121.7,38.2';
const cache = new Map();

function label(p) {
  const street = [p.housenumber, p.street].filter(Boolean).join(' ');
  const first = p.name && p.name !== street ? (street ? `${p.name}, ${street}` : p.name) : street;
  const tail = [p.city || p.district || p.county, [p.state === 'California' ? 'CA' : p.state, p.postcode].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  return [first, tail].filter(Boolean).join(', ');
}

router.get('/', async (req, res) => {
  const q = String(req.query.q || '').trim().slice(0, 120);
  if (q.length < 3) return res.json([]);
  const key = q.toLowerCase();
  if (cache.has(key)) return res.json(cache.get(key));
  try {
    const url = `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=6&lang=en&bbox=${BBOX}&lat=37.7749&lon=-122.4194`;
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 4000);
    const r = await fetch(url, { signal: ctrl.signal, headers: { 'User-Agent': 'saunaman-sf.com booking form' } });
    clearTimeout(timer);
    if (!r.ok) return res.json([]);
    const data = await r.json();
    const seen = new Set();
    const out = [];
    for (const f of data.features || []) {
      const p = f.properties || {};
      if (p.countrycode && p.countrycode !== 'US') continue;
      const [lng, lat] = f.geometry?.coordinates || [];
      const text = label(p);
      if (!text || seen.has(text) || !Number.isFinite(lat)) continue;
      seen.add(text);
      out.push({ label: text, lat, lng });
      if (out.length >= 5) break;
    }
    if (cache.size > 500) cache.clear();
    cache.set(key, out);
    res.json(out);
  } catch (e) {
    res.json([]);
  }
});

module.exports = router;
