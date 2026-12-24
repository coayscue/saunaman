import React, { useCallback, useEffect, useRef, useState } from 'react';
import { APIProvider, Map, AdvancedMarker, Pin, InfoWindow, useMap, useMapsLibrary, useApiLoadingStatus, APILoadingStatus } from '@vis.gl/react-google-maps';

const GOOGLE_MAPS_API_KEY = import.meta.env.VITE_GOOGLE_MAPS_API_KEY || '';
const SF_CENTER = { lat: 37.7849, lng: -122.4694 };
// Must match server/utils/bookingLocation.js: custom spots are accepted inside the SF Bay Area only.
export const BAY_AREA = { south: 37.2, west: -123.1, north: 38.2, east: -121.7 };
export const inBayArea = (lat, lng) => Number.isFinite(lat) && Number.isFinite(lng)
  && lat >= BAY_AREA.south && lat <= BAY_AREA.north && lng >= BAY_AREA.west && lng <= BAY_AREA.east;
const OUTSIDE_MESSAGE = 'We set up around the San Francisco Bay Area only. Pick a spot closer to the city.';
// If the Places library has not loaded by then, the search box works as a plain address field.
const PLACES_TIMEOUT_MS = 8000;
const pinAddress = (lat, lng) => `Dropped pin at ${lat.toFixed(5)}, ${lng.toFixed(5)}`;
const clip = text => String(text || '').trim().replace(/\s+/g, ' ').slice(0, 300);

// Plain address field: no Maps key, or Maps/Places failed to load. Still submits the typed text.
function AddressField({ value, onChange, placeholder, hint, error }) {
  return (
    <div className="location-address-field">
      <input type="text" className="places-autocomplete-input" value={value} placeholder={placeholder}
        autoComplete="street-address" enterKeyHint="done" maxLength={300} aria-label="Address"
        onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
        onChange={e => onChange(e.target.value)} />
      {(error || hint) && <p className={error ? 'location-picker-error' : 'location-picker-hint'} aria-live="polite">{error || hint}</p>}
    </div>
  );
}

function MapController({ target }) {
  const map = useMap();
  const lat = target?.center.lat, lng = target?.center.lng, zoom = target?.zoom;
  useEffect(() => {
    if (!map || !Number.isFinite(lat)) return;
    map.panTo({ lat, lng });
    // Zoom in for a new pin, but never zoom back out on someone who zoomed in to fine-tune it.
    if (zoom && (map.getZoom() || 0) < zoom) map.setZoom(zoom);
  }, [map, lat, lng, zoom]);
  return null;
}

function MapPicker({ locations, selectedLocation, onSelect, customPlace, onCustomPlace, customLabel }) {
  const status = useApiLoadingStatus();
  const places = useMapsLibrary('places');
  const geocoding = useMapsLibrary('geocoding');
  const inputRef = useRef(null);
  const autocompleteRef = useRef(null);
  const pinToken = useRef(0);
  const emitted = useRef(customPlace?.address || '');
  const [text, setText] = useState(customPlace?.address || '');
  const [error, setError] = useState('');
  const [timedOut, setTimedOut] = useState(false);
  const mapsFailed = status === APILoadingStatus.FAILED || status === APILoadingStatus.AUTH_FAILURE;
  const searchReady = !!places && !mapsFailed;
  const textOnly = !searchReady && (mapsFailed || timedOut);

  const label = useCallback(name => customLabel || name || 'Custom address', [customLabel]);
  const emit = useCallback(place => { emitted.current = place?.address || ''; onCustomPlace(place); }, [onCustomPlace]);

  useEffect(() => {
    if (places) return undefined;
    const timer = setTimeout(() => setTimedOut(true), PLACES_TIMEOUT_MS);
    return () => clearTimeout(timer);
  }, [places]);

  // Keep the box in step with changes made elsewhere (dragging the pin, a reverse-geocoded address).
  useEffect(() => {
    const address = customPlace?.address || '';
    if (address !== emitted.current) { emitted.current = address; setText(address); }
  }, [customPlace?.address]);

  useEffect(() => {
    if (!searchReady || !inputRef.current || autocompleteRef.current) return;
    const bounds = new window.google.maps.LatLngBounds({ lat: BAY_AREA.south, lng: BAY_AREA.west }, { lat: BAY_AREA.north, lng: BAY_AREA.east });
    const autocomplete = new places.Autocomplete(inputRef.current, {
      fields: ['geometry', 'name', 'formatted_address'],
      componentRestrictions: { country: 'us' },
      bounds,
      strictBounds: true,
    });
    autocompleteRef.current = autocomplete;
    autocomplete.addListener('place_changed', () => {
      const place = autocomplete.getPlace();
      const loc = place?.geometry?.location;
      if (!loc) return; // typed text already counts as the address
      const lat = loc.lat(), lng = loc.lng();
      if (!inBayArea(lat, lng)) { setError(OUTSIDE_MESSAGE); return; }
      const formatted = place.formatted_address || place.name || pinAddress(lat, lng);
      // Keep a park or venue name that the street address alone would lose.
      const address = clip(place.name && !formatted.toLowerCase().startsWith(place.name.toLowerCase()) ? `${place.name}, ${formatted}` : formatted);
      pinToken.current += 1;
      setError(''); setText(address);
      emit({ name: label(place.name), address, lat, lng });
    });
  }, [searchReady, places, emit, label]);

  useEffect(() => () => {
    if (autocompleteRef.current && window.google?.maps?.event) window.google.maps.event.clearInstanceListeners(autocompleteRef.current);
  }, []);

  // A pin from a map tap or a drag: place it now, then swap in the street address when Google has one.
  const placePin = (lat, lng) => {
    if (!inBayArea(lat, lng)) { setError(OUTSIDE_MESSAGE); return; }
    setError('');
    const token = ++pinToken.current;
    setText(pinAddress(lat, lng));
    emit({ name: label(), address: pinAddress(lat, lng), lat, lng });
    if (!geocoding) return;
    new geocoding.Geocoder().geocode({ location: { lat, lng } }).then(({ results }) => {
      const address = clip(results?.[0]?.formatted_address);
      if (token === pinToken.current && address.length >= 5) { setText(address); emit({ name: label(), address, lat, lng }); }
    }).catch(() => {}); // keep the coordinates as the address
  };

  // Look up a typed address after the customer pauses, so a backyard address works without
  // having to pick a suggestion. The typed text is accepted right away; coordinates follow.
  const typeTimer = useRef(null);
  useEffect(() => () => clearTimeout(typeTimer.current), []);
  const geocodeTyped = (value, token) => {
    if (!geocoding) return;
    new geocoding.Geocoder().geocode({
      address: value,
      componentRestrictions: { country: 'US' },
      bounds: { south: BAY_AREA.south, west: BAY_AREA.west, north: BAY_AREA.north, east: BAY_AREA.east },
    }).then(({ results }) => {
      if (token !== pinToken.current) return;
      const loc = results?.[0]?.geometry?.location;
      if (!loc) return; // keep the typed address as is
      const lat = loc.lat(), lng = loc.lng();
      if (!inBayArea(lat, lng)) { setError(OUTSIDE_MESSAGE); emit(null); return; }
      emit({ name: label(), address: clip(value), lat, lng });
    }).catch(() => {});
  };

  const handleType = value => {
    setText(value);
    setError('');
    const token = ++pinToken.current;
    clearTimeout(typeTimer.current);
    const typed = clip(value);
    if (typed.length < 5) { emit(null); return; }
    // The typed address counts as the location now (no coordinates yet).
    emit({ name: label(), address: typed, lat: null, lng: null });
    if (!textOnly) typeTimer.current = setTimeout(() => geocodeTyped(typed, token), 700);
  };

  const selected = locations.find(l => l.id === selectedLocation);
  const pinned = Number.isFinite(customPlace?.lat) && Number.isFinite(customPlace?.lng);
  const target = pinned
    ? { center: { lat: customPlace.lat, lng: customPlace.lng }, zoom: 15 }
    : selected ? { center: { lat: selected.lat, lng: selected.lng }, zoom: 14 } : null;
  const hint = textOnly
    ? 'Type the full street address or place where we should set up.'
    : pinned ? 'Got it. Drag the pin if it is a little off.' : 'Type your home or backyard address. Picking a suggestion is optional.';

  return (
    <div className="location-picker-with-map">
      <div className="form-group location-picker-search">
        <input
          ref={inputRef}
          type="text"
          className="places-autocomplete-input"
          value={text}
          placeholder="Your address, e.g. 123 Main St, San Francisco"
          aria-label="Address"
          autoComplete="off"
          enterKeyHint="search"
          maxLength={300}
          onKeyDown={e => { if (e.key === 'Enter') e.preventDefault(); }}
          onChange={e => handleType(e.target.value)}
        />
        <p className={error ? 'location-picker-error' : 'location-picker-hint'} aria-live="polite">{error || hint}</p>
      </div>
      {!mapsFailed && (
        <div className="location-map-container">
          <Map
            defaultCenter={SF_CENTER}
            defaultZoom={12}
            mapId="DEMO_MAP_ID"
            className="location-map"
            gestureHandling="cooperative"
            disableDefaultUI
            zoomControl
            clickableIcons={false}
            onClick={event => { const ll = event.detail.latLng; if (ll) placePin(ll.lat, ll.lng); }}
          >
            {target && <MapController target={target} />}
            {locations.map(loc => (
              <AdvancedMarker key={loc.id} position={{ lat: loc.lat, lng: loc.lng }} onClick={() => onSelect(loc.id)} title={loc.name}>
                <Pin
                  background={selectedLocation === loc.id ? '#BA160C' : '#4285F4'}
                  borderColor={selectedLocation === loc.id ? '#8B0000' : '#1a73e8'}
                  glyphColor="#fff"
                />
              </AdvancedMarker>
            ))}
            {pinned && (
              <AdvancedMarker
                position={{ lat: customPlace.lat, lng: customPlace.lng }}
                draggable
                title="Drag to the exact spot"
                onDragEnd={e => { if (e.latLng) placePin(e.latLng.lat(), e.latLng.lng()); }}
              >
                <Pin background="#BA160C" borderColor="#8B0000" glyphColor="#fff" />
              </AdvancedMarker>
            )}
            {selected && !pinned && (
              <InfoWindow position={{ lat: selected.lat, lng: selected.lng }} options={{ pixelOffset: { x: 0, y: -28 } }}>
                <div style={{ padding: '4px 0' }}>
                  <strong>{selected.name}</strong>
                  <br />
                  <span style={{ fontSize: '0.85rem', color: '#666' }}>{selected.address}</span>
                </div>
              </InfoWindow>
            )}
          </Map>
        </div>
      )}
    </div>
  );
}

/**
 * LocationPicker: preset pins (optional), address search (Google Places), tap-to-pin and a
 * draggable pin that reverse-geocodes to a street address. Without a Maps key, or when Maps
 * fails to load, it is a plain address field.
 *
 * Props:
 *   locations        - array of { id, name, address, lat, lng } shown as pins (may be empty)
 *   selectedLocation - id of the selected preset (or null)
 *   onSelect(id)     - a preset pin was clicked
 *   customPlace      - { name, address, lat, lng } or null (lat/lng null for a typed address)
 *   onCustomPlace(p) - the custom place changed; null while the address is incomplete
 *   customLabel      - name given to every custom place (e.g. 'Custom address'); defaults to the
 *                      Places result name, else 'Custom address'
 */
function LocationPicker({ locations = [], selectedLocation = null, onSelect = () => {}, customPlace, onCustomPlace, customLabel }) {
  const [text, setText] = useState(customPlace?.address || '');
  if (!GOOGLE_MAPS_API_KEY) {
    return (
      <div className="location-picker-with-map">
        <AddressField value={text} placeholder="Your address, e.g. 123 Main St, San Francisco" hint="Type your home or backyard address."
          onChange={value => { setText(value); onCustomPlace(value.trim() ? { name: customLabel || 'Custom address', address: clip(value), lat: null, lng: null } : null); }} />
      </div>
    );
  }
  return (
    <APIProvider apiKey={GOOGLE_MAPS_API_KEY} libraries={['places', 'geocoding']}>
      <MapPicker locations={locations} selectedLocation={selectedLocation} onSelect={onSelect}
        customPlace={customPlace} onCustomPlace={onCustomPlace} customLabel={customLabel} />
    </APIProvider>
  );
}

export default LocationPicker;
