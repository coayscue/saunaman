import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { DateTime } from 'luxon';
import api from '../api';
import StripePaymentForm from './StripePaymentForm';
import LocationPicker, { inBayArea } from './LocationPicker';
import { WaiverSections, WAIVER_AGREE_LABEL } from './LiabilityWaiver';
import { PACKAGES, DURATIONS, OCCASION_TYPES, HEARD_ABOUT, TIP_PERCENTS, sessionPrice, tipCentsFor, money, moneyCents } from '../pricing';

const ZONE = 'America/Los_Angeles';
const STEPS = ['Package', 'Date & time', 'Your details', 'Review & pay', 'Confirmed'];
const DOW = ['S', 'M', 'T', 'W', 'T', 'F', 'S'];
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const STRIPE_APPEARANCE = { theme: 'stripe', variables: { colorPrimary: '#1d1d1f', colorText: '#1d1d1f', borderRadius: '12px' } };

const hourLabel = iso => DateTime.fromISO(iso).setZone(ZONE).toFormat('h a');
const CUSTOM_NAME = 'Custom address';
// A customer's own address reads as the address itself; presets read as their name.
const placeTitle = place => (place?.name === CUSTOM_NAME || place?.custom ? place.address : place?.name) || '';
const dateLong = isoDate => DateTime.fromISO(isoDate, { zone: ZONE }).toFormat('cccc, LLLL d, yyyy');

function initialState(pkg = 1) {
  return {
    step: 0, pkg, dur: 2, size: PACKAGES[pkg].comfortable,
    date: null, slot: null, locationId: null, customPlace: null, customMode: false,
    occasionType: '', heard: '', story: '', name: '', phone: '', email: '', notes: '', waiver: false,
    tip: '0', tipCustom: '',
  };
}

function Rows({ rows }) {
  return (
    <div className="breakdown">
      <dl>
        {rows.map(([label, value, note, total]) => (
          <div key={label} className={`row${total ? ' row--total' : ''}`}>
            <dt>{label}{note && <small>{note}</small>}</dt>
            <dd>{value}</dd>
          </div>
        ))}
      </dl>
    </div>
  );
}

function Field({ id, label, hint, error, full, children }) {
  return (
    <div className={`x-field${full ? ' x-field--full' : ''}`}>
      <label htmlFor={id}>{label}{hint && <> <small>{hint}</small></>}</label>
      {children}
      <p className="x-err" id={`${id}-err`} aria-live="polite">{error || ''}</p>
    </div>
  );
}

// The private-session booking flow from the Dec 2026 redesign: a 5-step dialog backed by
// the real availability API, booking-request endpoints and Stripe Elements (authorize only).
function BookingDialog({ open, initialPackage, onClose }) {
  const [s, setS] = useState(() => initialState());
  const [errors, setErrors] = useState({});
  const [view, setView] = useState(() => DateTime.now().setZone(ZONE).startOf('month'));
  const [slots, setSlots] = useState([]);
  const [slotsMonth, setSlotsMonth] = useState('');
  const [availabilityError, setAvailabilityError] = useState('');
  const [refresh, setRefresh] = useState(0);
  const [allLocations, setAllLocations] = useState([]);
  const [dayLocations, setDayLocations] = useState(null);
  const [showWaiver, setShowWaiver] = useState(false);
  const [request, setRequest] = useState(null); // { id, clientSecret }
  const [submitting, setSubmitting] = useState(false);
  const [payError, setPayError] = useState('');
  const [result, setResult] = useState(null); // { status, requestId }
  const bodyRef = useRef(null);
  const panelRef = useRef(null);
  const set = patch => setS(prev => ({ ...prev, ...(typeof patch === 'function' ? patch(prev) : patch) }));
  // Update a details field and clear its error as soon as the visitor fixes it.
  const update = (key, value) => { set({ [key]: value }); setErrors(prev => (prev[key] ? { ...prev, [key]: undefined } : prev)); };
  const payRef = useRef(null);

  const pkg = PACKAGES[s.pkg];
  const subtotal = sessionPrice(s.pkg, s.dur);
  const tipCents = tipCentsFor(subtotal, s.tip, s.tipCustom);
  const tipTooHigh = tipCents > subtotal * 100;
  const totalCents = subtotal * 100 + tipCents;
  const perPersonCents = Math.round(totalCents / Math.max(1, s.size));
  const monthKey = view.toFormat('yyyy-LL');
  const availabilityReady = slotsMonth === `${monthKey}-${s.dur}` && !availabilityError;
  const locations = dayLocations || allLocations;
  const locked = dayLocations?.length === 1 && dayLocations[0].locked ? dayLocations[0] : null;
  const location = s.customPlace || locations.find(l => l.id === s.locationId) || null;

  // Open with the package the visitor chose; reset after a finished booking.
  useEffect(() => {
    if (!open) return;
    if (s.step === 4) { setS(initialState(initialPackage || 1)); setResult(null); setErrors({}); }
    else if (initialPackage) set({ pkg: initialPackage, size: PACKAGES[initialPackage].comfortable, step: 0 });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, initialPackage]);

  useEffect(() => {
    if (!open) return undefined;
    document.documentElement.classList.add('x-locked');
    return () => document.documentElement.classList.remove('x-locked');
  }, [open]);

  useEffect(() => {
    if (open && !allLocations.length) api.get('/private-bookings/locations').then(({ data }) => setAllLocations(data)).catch(() => {});
  }, [open, allLocations.length]);

  // Month of open start times for the chosen duration; ignore responses for months no longer shown.
  useEffect(() => {
    if (!open || s.step !== 1) return undefined;
    let active = true;
    setAvailabilityError('');
    api.get('/private-bookings/availability', { params: { start: view.toUTC().toISO(), end: view.plus({ months: 1 }).toUTC().toISO(), duration: s.dur } })
      .then(({ data }) => { if (active) { setSlots(data.slots); setSlotsMonth(`${monthKey}-${s.dur}`); } })
      .catch(() => { if (active) setAvailabilityError('Availability is temporarily unavailable. Try again in a moment.'); });
    return () => { active = false; };
  }, [open, s.step, view, monthKey, s.dur, refresh]);

  useEffect(() => {
    if (!open || s.step !== 1) return undefined;
    const timer = setInterval(() => setRefresh(n => n + 1), 60000);
    return () => clearInterval(timer);
  }, [open, s.step]);

  // Drop a chosen start time that is no longer offered (duration changed, or someone else took it).
  useEffect(() => {
    if (availabilityReady && s.slot && !slots.some(slot => slot.start === s.slot)) set({ slot: null });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [availabilityReady, slots]);

  // One location per day: once a session is booked or held that day, only that spot is offered.
  useEffect(() => {
    if (!s.date) { setDayLocations(null); return undefined; }
    let active = true;
    api.get('/private-bookings/available-locations', { params: { date: s.date } }).then(({ data }) => {
      if (!active) return;
      setDayLocations(data);
      const only = data.length === 1 && data[0].locked ? data[0] : null;
      if (only?.custom) set({ customPlace: { name: only.name, address: only.address, lat: only.lat, lng: only.lng, fromLock: true }, locationId: null, customMode: false });
      else if (only) set({ locationId: only.id, customPlace: null, customMode: false });
      else set(prev => ({ ...(prev.locationId && !data.some(l => l.id === prev.locationId) ? { locationId: null } : {}), ...(prev.customPlace?.fromLock ? { customPlace: null } : {}) }));
    }).catch(() => { if (active) setDayLocations(null); });
    return () => { active = false; };
  }, [s.date]);

  // Bring payment errors and the card form into view inside the scrolling dialog body.
  useEffect(() => { if (payError || request) payRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }, [payError, request]);

  const releaseHold = useCallback(() => {
    if (!request) return;
    // Frees the unpaid checkout hold so the same slot can be requested again right away.
    api.post(`/private-booking-requests/${request.id}/abandon`, { clientSecret: request.clientSecret }).catch(() => {});
    setRequest(null);
    setPayError('');
  }, [request]);

  const close = useCallback(() => {
    if (s.step === 4) { setS(initialState()); setResult(null); setErrors({}); }
    else releaseHold();
    onClose();
  }, [s.step, releaseHold, onClose]);

  const show = (step, { keepHold = false } = {}) => {
    if (step !== 3 && !keepHold) releaseHold();
    set({ step });
    setTimeout(() => {
      if (bodyRef.current) bodyRef.current.scrollTop = 0;
      bodyRef.current?.querySelector(`[data-pane="${step}"] h3`)?.focus({ preventScroll: true });
    }, 0);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKey = e => {
      if (e.key === 'Escape') close();
      if (e.key === 'Tab' && panelRef.current) {
        const focusable = [...panelRef.current.querySelectorAll('button, input, select, textarea, [tabindex]')].filter(el => !el.disabled && el.offsetParent !== null && el.tabIndex >= 0);
        if (!focusable.length) return;
        if (e.shiftKey && document.activeElement === focusable[0]) { e.preventDefault(); focusable.at(-1).focus(); }
        else if (!e.shiftKey && document.activeElement === focusable.at(-1)) { e.preventDefault(); focusable[0].focus(); }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [open, close]);

  useEffect(() => { if (open) setTimeout(() => bodyRef.current?.querySelector(`[data-pane="${s.step}"] h3`)?.focus({ preventScroll: true }), 0); }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const setSize = n => set({ size: Math.min(Math.max(Number.isFinite(n) ? n : 1, 1), pkg.max) });
  const choosePackage = value => set(prev => ({ pkg: value, size: Math.min(value === 2 && prev.size < 24 ? 24 : prev.size, PACKAGES[value].max) }));

  function checkWhen() {
    const next = {};
    if (!s.date) next.when = 'Pick a date to continue.';
    else if (!s.slot) next.when = 'Pick a start time to continue.';
    else if (!location) next.where = s.customMode ? 'Search an address, drop a pin, or type the address where we should set up.' : 'Pick where we should set up.';
    else if (s.customPlace && s.customPlace.address.trim().length < 5) next.where = 'Add the full address where we should set up.';
    else if (s.customPlace && s.customPlace.lat != null && !inBayArea(s.customPlace.lat, s.customPlace.lng)) next.where = 'We set up around the San Francisco Bay Area only.';
    setErrors(next);
    return !Object.keys(next).length;
  }
  function checkDetails() {
    const story = s.story.trim();
    const next = {};
    if (!s.occasionType) next.occasionType = 'Pick the occasion so we can plan for it.';
    if (story.length < 10) next.story = story ? 'A little more, please: at least 10 characters.' : "Tell us a bit about your group and what you're celebrating.";
    else if (story.length > 1000) next.story = 'Please keep it under 1,000 characters.';
    if (s.name.trim().length < 2) next.name = 'Please add your full name.';
    if (s.phone.replace(/\D/g, '').length < 10) next.phone = 'Add a cell number with area code, like 415 555 0123.';
    if (!EMAIL_RE.test(s.email.trim())) next.email = "That email doesn't look right yet.";
    if (s.notes.length > 1000) next.notes = 'Please keep it under 1,000 characters.';
    if (!s.waiver) next.waiver = 'Please agree to the waiver to continue.';
    setErrors(next);
    const first = ['occasionType', 'story', 'name', 'phone', 'email', 'notes', 'waiver'].find(k => next[k]);
    if (first) document.getElementById(`bk-${first}`)?.focus();
    return !first;
  }

  async function createRequest() {
    if (tipTooHigh) { setPayError('A tip can be at most the session subtotal.'); return; }
    setSubmitting(true); setPayError('');
    try {
      const { data } = await api.post('/private-booking-requests', {
        tentCount: s.pkg, duration: s.dur, date: s.slot,
        name: s.name.trim(), email: s.email.trim(), phone: s.phone.trim(), waiverAccepted: s.waiver,
        locationId: s.customPlace ? undefined : s.locationId,
        customLocation: s.customPlace ? {
          name: CUSTOM_NAME,
          address: s.customPlace.address.trim(),
          ...(Number.isFinite(s.customPlace.lat) && Number.isFinite(s.customPlace.lng) ? { lat: s.customPlace.lat, lng: s.customPlace.lng } : {}),
        } : undefined,
        occasionType: s.occasionType, occasion: s.story.trim(), heardAbout: s.heard || undefined,
        groupSize: s.size, notes: s.notes.trim() || undefined, tipCents,
      });
      setRequest({ id: data.requestId, clientSecret: data.clientSecret });
    } catch (err) {
      setPayError(err.response?.data?.error || 'Unable to start payment. Check your details and try again.');
    } finally { setSubmitting(false); }
  }

  async function handleAuthorized(paymentIntentId) {
    setPayError('');
    try {
      const { data } = await api.post(`/private-booking-requests/${request.id}/submitted`, { paymentIntentId });
      setResult({ status: data.status, requestId: request.id });
      setRequest(null);
      show(4, { keepHold: true }); // the hold is now an authorized request; never release it
    } catch (err) {
      setPayError(err.response?.data?.error || 'We could not confirm your request. Please contact support@saunaman-sf.com before trying again.');
    }
  }

  function next() {
    if (s.step === 0) return show(1);
    if (s.step === 1) { if (checkWhen()) show(2); return undefined; }
    if (s.step === 2) { if (checkDetails()) show(3); return undefined; }
    if (s.step === 3 && !request) return createRequest();
    if (s.step === 4) close();
    return undefined;
  }

  const slotStart = s.slot ? DateTime.fromISO(s.slot).setZone(ZONE) : null;
  const summaryRows = useMemo(() => {
    const rows = [
      ['Package', pkg.name, `${pkg.people} · private sauna tent on the SF waterfront`],
      ['Duration', `${s.dur} hours`, `${money(pkg.rate)}/hr · 2-hour minimum`],
      ['Date & time', slotStart ? `${slotStart.toFormat('ccc, LLL d')}, ${slotStart.toFormat('h a')}–${slotStart.plus({ hours: s.dur }).toFormat('h a')}` : '', 'San Francisco time'],
      s.customPlace
        ? ['Location', CUSTOM_NAME, s.customPlace.address]
        : ['Location', location?.name || '', location?.address && location.address !== location.name ? location.address : ''],
      ['Group size', `${s.size} people`, ''],
      ['Occasion', s.occasionType, s.story.trim()],
    ];
    if (s.heard) rows.push(['Heard about us', s.heard, '']);
    rows.push(['Contact', s.name.trim(), `${s.phone.trim()} · ${s.email.trim()}`]);
    if (s.notes.trim()) rows.push(['Notes', '', s.notes.trim()]);
    return rows;
  }, [pkg, s, slotStart, location]);
  const tipNote = s.tip === 'custom' ? 'Custom amount' : s.tip === '0' ? 'No tip' : `${s.tip}% of session subtotal`;
  const invoiceRows = totalLabel => [
    ['Session subtotal', money(subtotal), `${money(pkg.rate)}/hr × ${s.dur} hours`],
    ['Tip', moneyCents(tipCents), tipNote],
    ['Per person', moneyCents(perPersonCents), `${moneyCents(totalCents)} ÷ ${s.size}`],
    [totalLabel, moneyCents(totalCents), '', true],
  ];

  // Calendar for the visible month in San Francisco time.
  const today = DateTime.now().setZone(ZONE).startOf('day');
  const openDates = new Set(availabilityReady ? slots.map(slot => slot.date) : []);
  const daySlots = s.date && availabilityReady ? slots.filter(slot => slot.date === s.date) : [];
  const atFirstMonth = view <= today.startOf('month');
  const atLastMonth = view >= today.startOf('month').plus({ months: 5 });

  if (!open) return null;
  const nextLabel = s.step === 4 ? 'Back to home' : s.step === 3 ? (submitting ? 'Starting secure payment…' : `Continue to payment · ${moneyCents(totalCents)}`) : 'Continue';
  const hideNext = s.step === 3 && !!request;

  return (
    <div className="x-book" id="book" onClick={e => { if (e.target === e.currentTarget) close(); }}>
      <div className="x-book__panel" role="dialog" aria-modal="true" aria-labelledby="book-title" ref={panelRef}>
        <div className="x-book__top">
          <div className="x-book__bar">
            <div>
              <p className="x-book__title" id="book-title">Book a private session</p>
              <p className="x-steplabel" aria-live="polite">Step {s.step + 1} of 5 · {STEPS[s.step]}</p>
            </div>
            <button type="button" className="x-close" onClick={close} aria-label="Close booking">×</button>
          </div>
          <ol className="x-progress" aria-label="Booking progress">
            {STEPS.map((label, i) => {
              const done = i < s.step && s.step < 4;
              return (
                <li key={label} className={done ? 'is-done' : i === s.step ? 'is-current' : ''}>
                  <button type="button" disabled={!done} aria-current={i === s.step ? 'step' : undefined} onClick={() => done && show(i)}><span>{label}</span></button>
                </li>
              );
            })}
          </ol>
        </div>

        <div className="x-book__body" ref={bodyRef} onKeyDown={e => {
          if (e.key === 'Enter' && e.target.tagName === 'INPUT' && !['checkbox', 'radio'].includes(e.target.type) && !['bk-size', 'bk-tip-custom'].includes(e.target.id) && !e.target.closest('.sm-location-custom')) { e.preventDefault(); next(); }
        }}>
          {/* 1 Package */}
          <section className="x-pane" data-pane="0" hidden={s.step !== 0}>
            <h3 tabIndex={-1}>Pick your package</h3>
            <fieldset className="x-group">
              <legend>Package</legend>
              <div className="x-opts">
                {Object.values(PACKAGES).map(p => (
                  <label className="x-opt" key={p.tents}>
                    <input type="radio" name="pkg" value={p.tents} checked={s.pkg === p.tents} onChange={() => choosePackage(p.tents)} />
                    <b>{p.name}</b>
                    <span className="x-opt__fig">{money(p.rate)}/hr</span>
                    <small>2-hour minimum ({money(p.rate * 2)})</small>
                    <small>{p.people} ({p.cozy})</small>
                  </label>
                ))}
              </div>
              <p className="x-hint">Includes a private sauna tent set up on the SF waterfront.</p>
            </fieldset>
            <fieldset className="x-group">
              <legend>How long?</legend>
              <div className="x-opts">
                {DURATIONS.map(h => (
                  <label className="x-opt" key={h}>
                    <input type="radio" name="dur" value={h} checked={s.dur === h} onChange={() => set({ dur: h })} />
                    <b>{h} hours</b>
                    <small>{money(pkg.rate * h)}{h === 2 ? ' · minimum' : ''} · {money(pkg.rate)}/hr</small>
                  </label>
                ))}
              </div>
              <p className="x-hint">Time beyond your booking is billed at the same hourly rate, in hourly increments, to the card on file.</p>
            </fieldset>
            <div className="x-group">
              <label className="x-label" htmlFor="bk-size">Group size</label>
              <div className="x-stepper">
                <button type="button" onClick={() => setSize(s.size - 1)} disabled={s.size <= 1} aria-label="One fewer person">−</button>
                <input className="x-input" id="bk-size" inputMode="numeric" value={s.size} aria-describedby="bk-size-hint"
                  onChange={e => set({ size: e.target.value.replace(/\D/g, '') === '' ? '' : Number(e.target.value.replace(/\D/g, '')) })}
                  onBlur={e => setSize(parseInt(e.target.value, 10))} />
                <button type="button" onClick={() => setSize((Number(s.size) || 0) + 1)} disabled={s.size >= pkg.max} aria-label="One more person">+</button>
              </div>
              <p className="x-hint" id="bk-size-hint" aria-live="polite">
                {s.size >= pkg.max ? (s.pkg === 1 ? '20 is the max for 1 Tent. Bigger group? Pick 2 Tents.' : '40 is the max for 2 Tents.') : `Up to ${pkg.max} people with ${pkg.name}.`}
              </p>
            </div>
          </section>

          {/* 2 Date & time (and where we set up) */}
          <section className="x-pane" data-pane="1" hidden={s.step !== 1}>
            <h3 tabIndex={-1}>Pick a date and time</h3>
            <div className="x-cal">
              <div className="x-cal__head">
                <button type="button" className="x-close" disabled={atFirstMonth} onClick={() => setView(v => v.minus({ months: 1 }))} aria-label="Previous month">‹</button>
                <b aria-live="polite">{view.toFormat('LLLL yyyy')}</b>
                <button type="button" className="x-close" disabled={atLastMonth} onClick={() => setView(v => v.plus({ months: 1 }))} aria-label="Next month">›</button>
              </div>
              <div className="x-cal__grid">
                {DOW.map((d, i) => <span key={`dow-${i}`} className="x-cal__dow" aria-hidden="true">{d}</span>)}
                {Array.from({ length: view.weekday % 7 }).map((_, i) => <span key={`pad-${i}`} />)}
                {Array.from({ length: view.daysInMonth }).map((_, i) => {
                  const day = view.set({ day: i + 1 });
                  const iso = day.toISODate();
                  const disabled = !openDates.has(iso);
                  return (
                    <button type="button" key={iso} className={`x-day${day.hasSame(today, 'day') ? ' is-today' : ''}`} disabled={disabled}
                      aria-label={`${dateLong(iso)}${disabled ? ', unavailable' : ''}`} aria-pressed={s.date === iso}
                      onClick={() => { set({ date: iso, slot: null }); setErrors({}); }}>
                      {i + 1}
                    </button>
                  );
                })}
              </div>
            </div>
            <div className="x-group">
              {availabilityError ? <p className="x-err" role="alert">{availabilityError} <button type="button" className="x-textbtn" onClick={() => setRefresh(n => n + 1)}>Retry</button></p>
                : !availabilityReady && <p className="x-hint" role="status">Checking availability…</p>}
              <p className="x-label" id="bk-slots-label">{s.date ? `Start times on ${dateLong(s.date)} (${s.dur} hours)` : 'Pick a date to see start times'}</p>
              <div className="x-slots" role="group" aria-labelledby="bk-slots-label">
                {daySlots.map(slot => (
                  <button type="button" key={slot.start} className="x-slot" aria-pressed={s.slot === slot.start} onClick={() => { set({ slot: slot.start }); setErrors({}); }}>
                    <span>{hourLabel(slot.start)}</span><small>to {hourLabel(slot.end)}</small>
                  </button>
                ))}
              </div>
              {s.date && availabilityReady && !daySlots.length && <p className="x-hint">No start times left on this day. Pick another date.</p>}
              <p className="x-hint">All times are San Francisco time. Bookings need at least 36 hours' notice.</p>
              <p className="x-err" aria-live="polite">{errors.when || ''}</p>
            </div>
            {s.date && (
              <div className="x-group">
                <p className="x-label" id="bk-where-label">Where should we set up?</p>
                {locked ? (
                  <>
                    <p className="x-hint">We already have a session at {placeTitle(locked)} that day, so yours will be there too.</p>
                    <div className="x-slots" role="group" aria-labelledby="bk-where-label">
                      <button type="button" className="x-slot" aria-pressed="true"><span>{locked.custom ? CUSTOM_NAME : locked.name}</span>{locked.address !== locked.name && <small>{locked.address}</small>}</button>
                    </div>
                  </>
                ) : (
                  <>
                    <div className="x-slots" role="group" aria-labelledby="bk-where-label">
                      {locations.map(l => (
                        <button type="button" key={l.id} className="x-slot" aria-pressed={!s.customPlace && !s.customMode && s.locationId === l.id}
                          onClick={() => { set({ locationId: l.id, customPlace: null, customMode: false }); setErrors({}); }}>
                          <span>{l.name}</span>
                        </button>
                      ))}
                      <button type="button" className="x-slot" aria-pressed={s.customMode || !!s.customPlace} onClick={() => set({ customMode: true, locationId: null })}>
                        <span>Somewhere else</span><small className="sm-location-address">{s.customPlace ? s.customPlace.address : 'Enter an address or drop a pin'}</small>
                      </button>
                    </div>
                    {(s.customMode || s.customPlace) && (
                      <div className="sm-location-custom">
                        <LocationPicker locations={[]} selectedLocation={null} onSelect={() => {}} customPlace={s.customPlace} customLabel={CUSTOM_NAME}
                          onCustomPlace={place => { set({ customPlace: place, locationId: null }); setErrors({}); }} />
                      </div>
                    )}
                  </>
                )}
                <p className="x-err" aria-live="polite">{errors.where || ''}</p>
              </div>
            )}
          </section>

          {/* 3 Your details */}
          <section className="x-pane" data-pane="2" hidden={s.step !== 2}>
            <h3 tabIndex={-1}>Your details</h3>
            <div className="x-feature">
              <h4>Tell us about your event</h4>
              <div className="x-fields">
                <Field id="bk-occasionType" label="Occasion" error={errors.occasionType}>
                  <select className="x-input" id="bk-occasionType" value={s.occasionType} aria-invalid={!!errors.occasionType} aria-describedby="bk-occasionType-err" onChange={e => update('occasionType', e.target.value)}>
                    <option value="">Choose one</option>
                    {OCCASION_TYPES.map(o => <option key={o}>{o}</option>)}
                  </select>
                </Field>
                <Field id="bk-heard" label="How did you hear about us?" hint="Optional">
                  <select className="x-input" id="bk-heard" value={s.heard} onChange={e => update('heard', e.target.value)}>
                    <option value="">Choose one</option>
                    {HEARD_ABOUT.map(o => <option key={o}>{o}</option>)}
                  </select>
                </Field>
                <Field id="bk-story" full label="What's the occasion?" hint="Tell us a bit about your group and what you're celebrating" error={errors.story}>
                  <textarea className="x-input" id="bk-story" rows={3} maxLength={1000} value={s.story} aria-invalid={!!errors.story} aria-describedby="bk-story-err"
                    placeholder="e.g. Our swim club's end-of-season party, about 15 of us" onChange={e => update('story', e.target.value)} />
                </Field>
              </div>
            </div>
            <div className="x-fields">
              <Field id="bk-name" full label="Full name" error={errors.name}>
                <input className="x-input" id="bk-name" autoComplete="name" maxLength={150} value={s.name} aria-invalid={!!errors.name} aria-describedby="bk-name-err" onChange={e => update('name', e.target.value)} />
              </Field>
              <Field id="bk-phone" label="Cell phone" error={errors.phone}>
                <input className="x-input" id="bk-phone" type="tel" autoComplete="tel" inputMode="tel" maxLength={60} value={s.phone} aria-invalid={!!errors.phone} aria-describedby="bk-phone-err" onChange={e => update('phone', e.target.value)} />
              </Field>
              <Field id="bk-email" label="Email" error={errors.email}>
                <input className="x-input" id="bk-email" type="email" autoComplete="email" inputMode="email" maxLength={254} value={s.email} aria-invalid={!!errors.email} aria-describedby="bk-email-err" onChange={e => update('email', e.target.value)} />
              </Field>
              <Field id="bk-notes" full label="Anything else?" hint="Optional" error={errors.notes}>
                <textarea className="x-input" id="bk-notes" rows={2} maxLength={1000} value={s.notes} placeholder="Accessibility needs, questions, timing" onChange={e => update('notes', e.target.value)} />
              </Field>
            </div>
            <div className="x-group">
              <label className="x-check">
                <input type="checkbox" id="bk-waiver" checked={s.waiver} aria-invalid={!!errors.waiver} aria-describedby="bk-waiver-err" onChange={e => update('waiver', e.target.checked)} />
                {' '}<span>{WAIVER_AGREE_LABEL}</span>
              </label>
              <p><button type="button" className="x-textbtn" aria-expanded={showWaiver} aria-controls="bk-waiver-text" onClick={() => setShowWaiver(v => !v)}>{showWaiver ? 'Hide waiver' : 'Read waiver'}</button></p>
              <div className="x-waiver" id="bk-waiver-text" hidden={!showWaiver}><WaiverSections /></div>
              <p className="x-err" id="bk-waiver-err">{errors.waiver || ''}</p>
            </div>
          </section>

          {/* 4 Review & pay */}
          <section className="x-pane" data-pane="3" hidden={s.step !== 3}>
            <h3 tabIndex={-1}>Review &amp; pay</h3>
            <Rows rows={summaryRows} />
            <fieldset className="x-group x-tip" disabled={!!request}>
              <legend>Add a tip for your Sauna Man crew</legend>
              <div className="x-tips" role="group" aria-label="Tip amount">
                <button type="button" className="x-slot" aria-pressed={s.tip === '0'} onClick={() => set({ tip: '0' })}><span>No tip</span></button>
                {TIP_PERCENTS.map(pct => (
                  <button type="button" key={pct} className="x-slot" aria-pressed={s.tip === String(pct)} onClick={() => set({ tip: String(pct) })}>
                    <span>{pct}%</span><small>{moneyCents(tipCentsFor(subtotal, String(pct)))}</small>
                  </button>
                ))}
                <button type="button" className="x-slot" aria-pressed={s.tip === 'custom'} onClick={() => { set({ tip: 'custom' }); setTimeout(() => document.getElementById('bk-tip-custom')?.focus(), 0); }}><span>Custom</span></button>
              </div>
              {s.tip === 'custom' && (
                <div className="x-field">
                  <label htmlFor="bk-tip-custom">Custom tip ($)</label>
                  <input className="x-input" id="bk-tip-custom" inputMode="decimal" autoComplete="off" placeholder="0" value={s.tipCustom}
                    aria-invalid={tipTooHigh} onChange={e => set({ tipCustom: e.target.value.replace(/[^0-9.]/g, '') })} />
                  <p className="x-err" aria-live="polite">{tipTooHigh ? `A tip can be at most the session subtotal (${money(subtotal)}).` : ''}</p>
                </div>
              )}
              <p className="x-hint">Calculated on the session subtotal. Tips go to the crew.</p>
            </fieldset>
            <Rows rows={invoiceRows('Total')} />
            <div className="x-group" ref={payRef}>
              <p className="x-hint">Your card is authorized now and charged only once we approve your booking. Requests we can't confirm within 24 hours are released automatically.</p>
              {payError && <p className="x-err" role="alert">{payError}</p>}
              {request && (
                <>
                  <StripePaymentForm authorizeOnly clientSecret={request.clientSecret} appearance={STRIPE_APPEARANCE}
                    buttonLabel={`Authorize ${moneyCents(totalCents)} and request booking`} buttonClassName="x-cta" buttonStyle={{ marginTop: 20, width: '100%' }}
                    onSuccess={handleAuthorized} onError={setPayError} />
                  <p><button type="button" className="x-textbtn" onClick={releaseHold}>Change tip</button></p>
                </>
              )}
            </div>
          </section>

          {/* 5 Confirmed */}
          <section className="x-pane" data-pane="4" hidden={s.step !== 4}>
            <div className="x-done">
              <span className="x-done__mark" aria-hidden="true">✓</span>
              <h3 tabIndex={-1}>{result?.status === 'confirmed' ? "You're booked! See you on the water." : "Request sent! We'll confirm shortly."}</h3>
              <p className="x-hint">{result?.status === 'confirmed' ? 'Your booking is confirmed and a confirmation email is on its way.' : `Your card is authorized for ${moneyCents(totalCents)} and is charged only once we approve. We'll email you either way.`}</p>
              {result?.requestId && <><p className="x-hint">Reference</p><p className="x-code">{result.requestId.slice(0, 8).toUpperCase()}</p></>}
            </div>
            <Rows rows={[...summaryRows, ...invoiceRows(result?.status === 'confirmed' ? 'Paid' : 'Authorized')]} />
            <div className="cards">
              <div><h3>What to bring</h3><p>Swimsuit, towel, warm layers, sandals.</p></div>
              <div><h3>Where to meet</h3><p>We'll text you the exact spot the day before.</p></div>
            </div>
          </section>
        </div>

        <div className="x-book__foot">
          <div className="x-total" aria-live="polite" hidden={s.step === 4}>
            <b>{moneyCents(totalCents)}</b>
            <small>{s.dur} hrs · {s.size} people · {moneyCents(perPersonCents)} each</small>
          </div>
          <button type="button" className="x-cta x-cta--quiet" hidden={s.step === 0 || s.step === 4} onClick={() => (request ? releaseHold() : show(s.step - 1))}>Back</button>
          {!hideNext && <button type="button" className="x-cta" disabled={submitting || (s.step === 3 && tipTooHigh)} onClick={next}>{nextLabel}</button>}
        </div>
      </div>
    </div>
  );
}

export default BookingDialog;
