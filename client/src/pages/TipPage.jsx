import React, { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { DateTime } from 'luxon';
import api from '../api';
import StripePaymentForm from '../components/StripePaymentForm';
import { moneyCents } from '../pricing';
import '../styles/site.css';
import '../styles/site-extra.css';

const ZONE = 'America/Los_Angeles';
const INSTAGRAM = 'https://www.instagram.com/saunamansf/';
const REVIEW_MAX = 1000;
const STRIPE_APPEARANCE = { theme: 'stripe', variables: { colorPrimary: '#1d1d1f', colorText: '#1d1d1f', borderRadius: '12px' } };

// Custom tip typed in dollars, returned in whole cents (0 when empty or invalid).
function customCents(value) {
  const dollars = parseFloat(String(value || '').replace(/[^0-9.]/g, ''));
  return Number.isFinite(dollars) && dollars > 0 ? Math.round(dollars * 100) : 0;
}

async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; }
  catch { return false; }
}

// After the tip (or "No tip"): a 1–5 star rating and a short review, saved for the owner to approve.
// 4–5 stars are then invited to post on Google; 1–3 stars stay private feedback.
function ReviewStep({ token, heading, intro }) {
  const [rating, setRating] = useState(0);
  const [text, setText] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(null); // { rating, text, googleReviewUrl }
  const [skipped, setSkipped] = useState(false);
  const [copied, setCopied] = useState('');

  async function submit(e) {
    e.preventDefault();
    if (!rating) { setError('Tap a star to rate your session.'); return; }
    setSaving(true); setError('');
    try {
      const { data } = await api.post(`/tips/${token}/review`, { rating, text: text.trim() });
      setSaved(data);
    } catch (err) {
      if (err.response?.status === 409) setSaved({ rating, text: text.trim(), googleReviewUrl: null, already: true });
      else setError(err.response?.data?.error || 'Unable to save your review. Please try again.');
    } finally { setSaving(false); }
  }

  if (skipped) {
    return (
      <section className="sm-tip__card">
        <h1>{heading}</h1>
        <p className="x-hint">We hope to see you back on the water soon.</p>
      </section>
    );
  }
  if (saved && saved.rating >= 4) {
    return (
      <section className="sm-tip__card">
        <h1>You made our day</h1>
        <p className="x-hint">Thank you for the kind words. Reviews on Google are how most people find us, so if you have a minute, would you post yours there too?</p>
        {saved.googleReviewUrl && <a className="x-cta sm-tip__google" href={saved.googleReviewUrl} target="_blank" rel="noopener noreferrer">Post it on Google</a>}
        {saved.text && (
          <div className="sm-tip__copy">
            <p className="sm-tip__quote">"{saved.text}"</p>
            <button type="button" className="x-cta x-cta--quiet" onClick={async () => setCopied((await copyText(saved.text)) ? 'Copied. Paste it into Google.' : 'Select the text above to copy it.')}>Copy your review</button>
            <p className="x-hint" aria-live="polite">{copied}</p>
          </div>
        )}
        <a className="x-textbtn sm-tip__ig" href={INSTAGRAM} target="_blank" rel="noopener noreferrer">Tag us on Instagram @saunamansf</a>
      </section>
    );
  }
  if (saved) {
    return (
      <section className="sm-tip__card">
        <h1>Thank you for telling us</h1>
        <p className="x-hint">Your feedback goes straight to AJ, and we will use it to make the next session better. If you would like to talk it through, email <a href="mailto:support@saunaman-sf.com">support@saunaman-sf.com</a>.</p>
      </section>
    );
  }
  return (
    <section className="sm-tip__card">
      <h1>{heading}</h1>
      <p className="x-hint">{intro}</p>
      <form className="x-group" onSubmit={submit}>
        <fieldset className="x-group">
          <legend>How was your session?</legend>
          <div className="sm-stars" role="radiogroup" aria-label="Rating">
            {[1, 2, 3, 4, 5].map(n => (
              <button type="button" key={n} role="radio" aria-checked={rating === n} aria-label={`${n} star${n > 1 ? 's' : ''}`}
                className={n <= rating ? 'is-on' : ''} onClick={() => { setRating(n); setError(''); }}>★</button>
            ))}
          </div>
        </fieldset>
        <div className="x-field">
          <label htmlFor="review-text">Tell us about it <small>Optional</small></label>
          <textarea className="x-input" id="review-text" rows={4} maxLength={REVIEW_MAX} value={text} placeholder="What made your session?" onChange={e => setText(e.target.value)} />
        </div>
        {error && <p className="x-err" role="alert">{error}</p>}
        <button type="submit" className="x-cta" disabled={saving}>{saving ? 'Sending…' : 'Send review'}</button>
        <p><button type="button" className="x-textbtn" onClick={() => setSkipped(true)}>Skip</button></p>
      </form>
    </section>
  );
}

// /tip/:token — the optional post-session tip, reached from the link emailed (or texted) after a session.
function TipPage() {
  const { token } = useParams();
  const [info, setInfo] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [choice, setChoice] = useState(null); // 'none' | 18 | 20 | 25 | 'custom'
  const [custom, setCustom] = useState('');
  const [payment, setPayment] = useState(null); // { clientSecret, amountCents }
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(null); // { tipCents } | { none: true }

  useEffect(() => {
    let active = true;
    api.get(`/tips/${token}`)
      .then(({ data }) => { if (active) { setInfo(data); setChoice(data.defaultPercent ?? null); } })
      .catch(err => { if (active) setLoadError(err.response?.data?.error || 'We could not load this tip link. Please try again in a moment.'); });
    return () => { active = false; };
  }, [token]);

  const pick = value => { setChoice(value); setPayment(null); setError(''); };
  const amountCents = !info || choice === null || choice === 'none' ? 0
    : choice === 'custom' ? customCents(custom)
      : info.options.find(o => o.percent === choice)?.cents || 0;
  const customError = choice === 'custom' && custom && info && (amountCents < info.minTipCents || amountCents > info.maxTipCents)
    ? `Enter between ${moneyCents(info.minTipCents)} and ${moneyCents(info.maxTipCents)}.` : '';

  async function startPayment() {
    if (choice === 'none') { setDone({ none: true }); return; }
    if (!amountCents || customError) { setError(customError || 'Choose a tip amount.'); return; }
    setStarting(true); setError('');
    try {
      const body = choice === 'custom' ? { customCents: amountCents } : { percent: choice };
      const { data } = await api.post(`/tips/${token}/intent`, body);
      setPayment(data);
    } catch (err) {
      setError(err.response?.data?.error || 'Unable to start the payment. Please try again.');
    } finally { setStarting(false); }
  }

  async function handlePaid(paymentIntentId) {
    try {
      const { data } = await api.post(`/tips/${token}/confirm`, { paymentIntentId });
      setDone({ tipCents: data.tipCents });
    } catch (err) {
      // A duplicate payment is refunded by the server: say so. Otherwise the payment went through and
      // Stripe's webhook records it, so carry on to the review step.
      if (err.response?.status === 409) setError(err.response.data?.error || 'We could not confirm your tip.');
      else setDone({ tipCents: payment.amountCents });
    }
  }

  const session = info?.session;
  const start = session ? DateTime.fromISO(session.start).setZone(ZONE) : null;
  const end = session ? DateTime.fromISO(session.end).setZone(ZONE) : null;
  const tippedCents = done?.tipCents ?? (info?.tipped ? info.tipCents : null);
  const finished = tippedCents != null || !!done?.none;

  return (
    <div className="sm-site">
      <div className="page">
      <header className="x-topnav"><Link className="x-logo" to="/">SAUNA MAN</Link></header>
      <main className="sm-tip">
        {!info && !loadError && <p className="x-hint" role="status">Loading…</p>}
        {loadError && (
          <section className="sm-tip__card">
            <h1>Tip link unavailable</h1>
            <p role="alert">{loadError}</p>
            <p className="x-hint">Questions? Email <a href="mailto:support@saunaman-sf.com">support@saunaman-sf.com</a>.</p>
          </section>
        )}
        {info && (finished ? (
          info.reviewed && !done ? (
            <section className="sm-tip__card">
              <h1>Thank you!</h1>
              <p className="x-hint">{tippedCents != null ? `Your ${moneyCents(tippedCents)} tip went straight to the crew. ` : ''}We hope to see you back on the water soon.</p>
            </section>
          ) : (
            <ReviewStep token={token}
              heading={tippedCents != null ? 'Thank you!' : 'Thanks for coming out!'}
              intro={tippedCents != null ? `Your ${moneyCents(tippedCents)} tip goes straight to the crew who stoked the fire and hauled the tents. One last thing: how did we do?` : 'No tip needed, we loved having you. One last thing: how did we do?'} />
          )
        ) : (
          <>
            <section className="sm-tip__card">
              <h1>{`Thanks for joining us${info.firstName ? `, ${info.firstName}` : ''}`}</h1>
              <p className="x-hint">If you would like to thank the crew who stoked the fire and hauled the tents, you can leave an optional tip below.</p>
              <div className="breakdown">
                <dl>
                  <div className="row"><dt>Session</dt><dd>{start ? `${start.toFormat('ccc, LLL d')}, ${start.toFormat('h a')}–${end.toFormat('h a')}` : ''}</dd></div>
                  <div className="row"><dt>Location{session.location.address && session.location.address !== session.location.name && <small>{session.location.address}</small>}</dt><dd>{session.location.name === 'Custom address' ? 'Custom address' : session.location.name}</dd></div>
                  <div className="row"><dt>Package</dt><dd>{session.packageName}{session.duration ? ` · ${session.duration} hours` : ''}</dd></div>
                  <div className="row"><dt>Session subtotal</dt><dd>{moneyCents(info.sessionAmountCents)}</dd></div>
                </dl>
              </div>
            </section>

            <section className="sm-tip__card">
              <fieldset className="x-group" disabled={!!payment}>
                <legend>Add a tip for your Sauna Man crew</legend>
                <div className="x-tips" role="group" aria-label="Tip amount">
                  {info.options.map(o => (
                    <button type="button" key={o.percent} className="x-slot" aria-pressed={choice === o.percent} onClick={() => pick(o.percent)}>
                      <span>{o.percent}%</span><small>{moneyCents(o.cents)}</small>
                    </button>
                  ))}
                  <button type="button" className="x-slot" aria-pressed={choice === 'custom'} onClick={() => { pick('custom'); setTimeout(() => document.getElementById('tip-custom')?.focus(), 0); }}><span>Custom</span></button>
                  <button type="button" className="x-slot" aria-pressed={choice === 'none'} onClick={() => pick('none')}><span>No tip</span></button>
                </div>
                {choice === 'custom' && (
                  <div className="x-field sm-tip__custom">
                    <label htmlFor="tip-custom">Custom tip ($)</label>
                    <input className="x-input" id="tip-custom" inputMode="decimal" autoComplete="off" placeholder="0" value={custom}
                      aria-invalid={!!customError} onChange={e => { setCustom(e.target.value.replace(/[^0-9.]/g, '')); setError(''); }} />
                    <p className="x-err" aria-live="polite">{customError}</p>
                  </div>
                )}
                <p className="x-hint">Percentages are of the session subtotal. Tips go to the crew.</p>
              </fieldset>
              {error && <p className="x-err" role="alert">{error}</p>}
              {!payment && (
                <button type="button" className="x-cta" disabled={choice === null || starting || !!customError || (choice !== 'none' && !amountCents)} onClick={startPayment}>
                  {choice === 'none' ? 'Continue without a tip' : starting ? 'Starting secure payment…' : amountCents ? `Continue · ${moneyCents(amountCents)}` : 'Choose a tip'}
                </button>
              )}
              {payment && (
                <div className="sm-tip__pay">
                  <StripePaymentForm clientSecret={payment.clientSecret} appearance={STRIPE_APPEARANCE}
                    buttonLabel={`Tip ${moneyCents(payment.amountCents)}`} buttonClassName="x-cta" buttonStyle={{ marginTop: 20, width: '100%' }}
                    onSuccess={handlePaid} onError={setError} />
                  <p><button type="button" className="x-textbtn" onClick={() => setPayment(null)}>Change amount</button></p>
                </div>
              )}
            </section>
          </>
        ))}
      </main>
      </div>
    </div>
  );
}

export default TipPage;
