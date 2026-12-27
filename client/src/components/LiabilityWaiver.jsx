import React from 'react';

export const WAIVER_TITLE = 'Sauna Man Contrast Therapy — Waiver, Release & Booking Terms';
export const WAIVER_AGREE_LABEL = 'I have read and agree to the Waiver, Release & Booking Terms';

const SECTIONS = [
  ['1. Activities', 'I am voluntarily taking part in sauna sessions and optional cold-water immersion, including open-water dips in San Francisco Bay or the Pacific Ocean, provided by Sauna Man Contrast Therapy LLC ("Sauna Man").'],
  ['2. Known risks', 'I understand these activities carry risks, including dehydration, overheating, heat exhaustion or stroke, burns from hot surfaces or stones, dizziness, fainting, cold shock, hypothermia, cardiac stress, strong currents, waves, cold water, slippery or uneven beach terrain, changing weather, and in rare cases serious injury or death. I accept these risks.'],
  ['3. Health', 'I confirm I am in good health. I will not participate, or will consult a doctor first, if I am pregnant, have a heart condition, high or low blood pressure, epilepsy, or any condition affected by heat or cold. I will not use the sauna or enter the water under the influence of alcohol or drugs.'],
  ['4. My responsibility', "I will follow the crew's instructions, limit my time in the heat, hydrate, exit if I feel unwell, and enter the water only within my ability. Cold-water entry is always optional. Guests under 18 need a parent or guardian to sign and attend."],
  ['5. Release', 'To the fullest extent allowed by law, I release Sauna Man, its owners, staff and agents from claims arising from my participation, except those caused by gross negligence or willful misconduct. This applies to me, my heirs and anyone claiming on my behalf.'],
  ['6. Property', 'I am responsible for my belongings and for any damage I or my guests cause to equipment.'],
  ['7. Billing', 'Private sessions are billed hourly with a 2-hour minimum: $225 per hour for one tent and $350 per hour for two tents. My card is authorized when I book and charged once Sauna Man approves the booking. Time beyond the booked session is billed at the same hourly rate, in hourly increments, to the card on file. Tips are optional, are not charged when I book, and are only paid if I choose to leave one using the link sent after my session.'],
  ['8. Agreement', 'This agreement covers this and future sessions. If any part is found unenforceable, the rest still applies. I have read it and sign voluntarily.'],
];

// The waiver text alone, used inside the booking flow and on the waiver page.
// A custom hourly rate (from a ?rate= link) replaces the standard pricing in Billing.
function billingText(rate) {
  return `Private sessions are billed hourly with a 2-hour minimum at $${rate} per hour. My card is authorized when I book and charged once Sauna Man approves the booking. Time beyond the booked session is billed at the same hourly rate, in hourly increments, to the card on file. Tips are optional, are not charged when I book, and are only paid if I choose to leave one using the link sent after my session.`;
}

export function WaiverSections({ rate } = {}) {
  const sections = rate
    ? SECTIONS.map(([h, t]) => (h === '7. Billing' ? [h, billingText(rate)] : [h, t]))
    : SECTIONS;
  return (
    <>
      <h4>{WAIVER_TITLE}</h4>
      {sections.map(([heading, text]) => (
        <React.Fragment key={heading}>
          <h5>{heading}</h5>
          <p>{text}</p>
        </React.Fragment>
      ))}
    </>
  );
}

function LiabilityWaiver({ accepted, onChange, rate }) {
  return (
    <>
      <div className="waiver-text">
        <WaiverSections rate={rate} />
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 12, cursor: 'pointer' }}>
        <input
          type="checkbox"
          checked={accepted}
          onChange={e => onChange(e.target.checked)}
        />
        {WAIVER_AGREE_LABEL}
      </label>
    </>
  );
}

export default LiabilityWaiver;
