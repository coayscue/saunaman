// Private session pricing shown to customers. The server (server/utils/bookingRules.js)
// is the source of truth and recalculates every amount; keep these in sync.
export const PACKAGES = {
  1: { tents: 1, name: '1 Tent', rate: 250, people: '12–20 people', comfortable: 12, max: 20, cozy: '12 comfortably, 20 if you get real cozy' },
  2: { tents: 2, name: '2 Tents', rate: 350, people: '24–40 people', comfortable: 24, max: 40, cozy: '24 comfortably, 40 if you get real cozy' },
};
export const DURATIONS = [2, 3, 4];
export const MIN_PRICE = PACKAGES[1].rate * 2;
export const OCCASION_TYPES = ['Team event / holiday party', 'Birthday or celebration', 'Run, swim or cycling club', 'Bachelor/bachelorette', 'Recovery after a race', 'Just friends', 'Other'];
export const HEARD_ABOUT = ['Instagram', 'Friend', 'Salty Dogs', 'Bare Ritual', 'Google', 'Other'];

export function sessionPrice(tents, hours) {
  return PACKAGES[tents].rate * hours;
}
export function money(dollars) {
  return '$' + dollars.toLocaleString('en-US', { minimumFractionDigits: dollars % 1 ? 2 : 0, maximumFractionDigits: 2 });
}
export function moneyCents(cents) {
  return money(Math.round(cents) / 100);
}
