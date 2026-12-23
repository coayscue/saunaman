// Where a private session is set up: one of the preset LOCATIONS, or a custom address the
// customer typed or pinned. Custom spots must be in the SF Bay Area; coordinates are optional
// so a plain typed address (no Google Maps on the client) still goes through.
const CUSTOM_NAME = 'Custom address';
const BAY_AREA = { minLat: 37.2, maxLat: 38.2, minLng: -123.1, maxLng: -121.7 };
const SAME_SPOT_METERS = 200;

function hasCoords(location) {
  return location != null && Number.isFinite(location.lat) && Number.isFinite(location.lng);
}
function inBayArea(lat, lng) {
  return lat >= BAY_AREA.minLat && lat <= BAY_AREA.maxLat && lng >= BAY_AREA.minLng && lng <= BAY_AREA.maxLng;
}
// Great-circle distance in meters.
function distanceMeters(a, b) {
  const rad = d => (d * Math.PI) / 180, R = 6371000;
  const dLat = rad(b.lat - a.lat), dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}
const invalid = message => { const error = new Error(message); error.validation = true; return error; };
const toNumber = value => (value === '' || value == null ? NaN : Number(value));

// Validates a custom location ({ address, lat?, lng? }) and returns what is stored.
function customLocation(input) {
  if (!input || typeof input !== 'object') throw invalid('Enter the address where we should set up.');
  const address = typeof input.address === 'string' ? input.address.trim().replace(/\s+/g, ' ') : '';
  if (address.length < 5 || address.length > 300) throw invalid('Enter an address between 5 and 300 characters.');
  const coordsGiven = input.lat != null || input.lng != null;
  if (!coordsGiven) return { name: CUSTOM_NAME, address };
  const lat = toNumber(input.lat), lng = toNumber(input.lng);
  if (!Number.isFinite(lat) || !Number.isFinite(lng)) throw invalid('That map pin is not valid. Search the address again or move the pin.');
  if (!inBayArea(lat, lng)) throw invalid('We set up around the San Francisco Bay Area only. Pick a spot closer to the city.');
  return { name: CUSTOM_NAME, address, lat, lng };
}

// Resolves the location from a booking request body. Accepts a preset `locationId`, a custom
// `customLocation` object { address, lat, lng }, or the older string form (`customLocation`
// holding the address) from clients built before custom pins carried coordinates.
function resolveLocation(body, presets) {
  if (body.locationId) {
    const preset = presets.find(l => l.id === body.locationId);
    if (!preset) throw invalid('Pick one of our locations or enter an address.');
    return { name: preset.name, address: preset.address, lat: preset.lat, lng: preset.lng };
  }
  if (typeof body.customLocation === 'string') return customLocation({ address: body.customLocation });
  return customLocation(body.customLocation);
}

module.exports = { CUSTOM_NAME, BAY_AREA, SAME_SPOT_METERS, hasCoords, inBayArea, distanceMeters, customLocation, resolveLocation };
