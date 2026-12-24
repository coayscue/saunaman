import React, { useEffect, useRef, useState } from 'react';
import api from '../api';
import { inBayArea } from './LocationPicker';

const clip = t => String(t || '').trim().replace(/\s+/g, ' ').slice(0, 300);

// Address box for a customer's own spot (a backyard, a home). Suggests real Bay Area addresses
// as they type; a typed address is accepted too, so nobody is stuck if a suggestion is missing.
export default function AddressAutocomplete({ customPlace, onCustomPlace, customLabel = 'Custom address' }) {
  const [text, setText] = useState(customPlace?.address || '');
  const [items, setItems] = useState([]);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [loading, setLoading] = useState(false);
  const timer = useRef(null);
  const reqId = useRef(0);
  const picked = Number.isFinite(customPlace?.lat);

  useEffect(() => () => clearTimeout(timer.current), []);

  const search = q => {
    const id = ++reqId.current;
    setLoading(true);
    api.get('/address-suggest', { params: { q } })
      .then(({ data }) => { if (id === reqId.current) { setItems(Array.isArray(data) ? data.filter(d => inBayArea(d.lat, d.lng)) : []); setActive(-1); } })
      .catch(() => { if (id === reqId.current) setItems([]); })
      .finally(() => { if (id === reqId.current) setLoading(false); });
  };

  const onType = value => {
    setText(value);
    setOpen(true);
    const typed = clip(value);
    onCustomPlace(typed.length >= 5 ? { name: customLabel, address: typed, lat: null, lng: null } : null);
    clearTimeout(timer.current);
    if (typed.length < 3) { reqId.current += 1; setItems([]); setLoading(false); return; }
    timer.current = setTimeout(() => search(typed), 250);
  };

  const choose = item => {
    setText(item.label);
    setItems([]);
    setOpen(false);
    onCustomPlace({ name: customLabel, address: clip(item.label), lat: item.lat, lng: item.lng });
  };

  const onKeyDown = e => {
    if (e.key === 'ArrowDown') { e.preventDefault(); setActive(a => Math.min(a + 1, items.length - 1)); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); setActive(a => Math.max(a - 1, 0)); }
    else if (e.key === 'Enter') { e.preventDefault(); if (open && items[active >= 0 ? active : 0]) choose(items[active >= 0 ? active : 0]); }
    else if (e.key === 'Escape') setOpen(false);
  };

  const show = open && items.length > 0;
  return (
    <div className="address-ac">
      <input type="text" className="places-autocomplete-input" value={text}
        placeholder="Start typing your address" aria-label="Address" autoComplete="off"
        autoCorrect="off" spellCheck={false} enterKeyHint="search" maxLength={300}
        role="combobox" aria-expanded={show} aria-autocomplete="list"
        onChange={e => onType(e.target.value)} onKeyDown={onKeyDown}
        onFocus={() => setOpen(true)} onBlur={() => setTimeout(() => setOpen(false), 150)} />
      {show && (
        <ul className="address-ac-list" role="listbox">
          {items.map((item, i) => (
            <li key={item.label} role="option" aria-selected={i === active}
              className={i === active ? 'is-active' : ''}
              onMouseDown={e => { e.preventDefault(); choose(item); }}>
              {item.label}
            </li>
          ))}
        </ul>
      )}
      <p className="location-picker-hint" aria-live="polite">
        {picked ? 'Got it.' : loading ? 'Looking up addresses…' : 'Pick a suggestion, or just type the full address.'}
      </p>
    </div>
  );
}
