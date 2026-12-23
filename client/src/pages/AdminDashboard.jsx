import AvailabilityManager from '../components/AvailabilityManager';
import React, { useState, useEffect, useCallback } from 'react';
import { useLocation } from 'react-router-dom';
import { Calendar, momentLocalizer } from 'react-big-calendar';
import moment from 'moment';
import 'react-big-calendar/lib/css/react-big-calendar.css';
import api from '../api';
import LocationPicker from '../components/LocationPicker';

const localizer = momentLocalizer(moment);

function AdminDashboard() {
  const location = useLocation();
  const [syncMessage, setSyncMessage] = useState('');
  const [syncBusy, setSyncBusy] = useState(false);
  const [calendarStatus, setCalendarStatus] = useState('Checking connection…');
  const refreshCalendar = () => api.get('/google-calendar/status').then(({ data }) => setCalendarStatus(data.status)).catch(() => setCalendarStatus('unavailable'));
  useEffect(() => { refreshCalendar(); }, []);
  const connectCalendar = async () => {
    try {
      const { data } = await api.post('/google-calendar/connect');
      window.open(data.url, '_blank', 'noopener,noreferrer');
    } catch (err) { setCalendarStatus(err.response?.data?.error || 'Unable to connect'); }
  };
  const [bookingRequests, setBookingRequests] = useState([]);
  const [requestError, setRequestError] = useState('');
  const [deciding, setDeciding] = useState('');
  const refreshRequests = async () => {
    try { const { data } = await api.get('/private-booking-requests'); setBookingRequests(data); setRequestError(''); }
    catch { setRequestError('Unable to load booking requests'); }
  };
  useEffect(() => { refreshRequests(); const timer = setInterval(refreshRequests, 15000); return () => clearInterval(timer); }, []);
  const decideRequest = async (id, decision) => {
    if (!window.confirm(decision === 'approve' ? 'Approve this request and capture payment?' : 'Deny this request and release the full authorization or refund the full captured payment?')) return;
    setDeciding(id);
    try { await api.post(`/private-booking-requests/${id}/${decision}`); await refreshRequests(); await loadData(); }
    catch (err) { setRequestError(err.response?.data?.error || 'Unable to process decision'); }
    finally { setDeciding(''); }
  };
  // After the session: mark it complete and email the customer an optional tip link.
  const sendTipLink = async request => {
    const again = !!request.tipLinkSentAt;
    if (!window.confirm(again ? `Send ${request.customer.name} a new tip link? Earlier links keep working until they expire.` : `Mark this session complete and email ${request.customer.name} a thank-you with an optional tip link?`)) return;
    setDeciding(request._id);
    try { await api.post(`/private-booking-requests/${request._id}/complete`); await refreshRequests(); }
    catch (err) { setRequestError(err.response?.data?.error || 'Unable to send the tip link'); }
    finally { setDeciding(''); }
  };
  // A fresh tip link AJ can text the customer himself: the share sheet on phones, else the clipboard.
  const [tipLinkNote, setTipLinkNote] = useState({});
  const shareTipLink = async request => {
    setDeciding(request._id);
    try {
      const { data } = await api.post(`/private-booking-requests/${request._id}/tip-link`);
      const firstName = request.customer.name.trim().split(/\s+/)[0];
      const text = `Hi ${firstName}, thanks for saunaing with us! If you'd like to tip the crew or leave a quick review, here's the link:`;
      let note;
      if (navigator.share && window.matchMedia?.('(pointer: coarse)').matches) {
        try { await navigator.share({ title: 'Sauna Man', text, url: data.url }); note = 'Shared.'; }
        catch (e) { note = e?.name === 'AbortError' ? '' : null; }
      }
      if (note === undefined || note === null) {
        try { await navigator.clipboard.writeText(`${text} ${data.url}`); note = 'Link copied. Paste it into a text to the customer.'; }
        catch { window.prompt('Copy this tip link:', data.url); note = ''; }
      }
      setTipLinkNote(prev => ({ ...prev, [request._id]: note }));
      await refreshRequests();
    } catch (err) { setRequestError(err.response?.data?.error || 'Unable to create a tip link'); }
    finally { setDeciding(''); }
  };
  const [sessionReviews, setSessionReviews] = useState([]);
  const [reviewError, setReviewError] = useState('');
  const refreshSessionReviews = async () => {
    try { const { data } = await api.get('/session-reviews'); setSessionReviews(data); setReviewError(''); }
    catch { setReviewError('Unable to load session reviews'); }
  };
  useEffect(() => { refreshSessionReviews(); }, []);
  const setReviewApproved = async (review, approved) => {
    try { const { data } = await api.patch(`/session-reviews/${review._id}`, { approved }); setSessionReviews(list => list.map(r => (r._id === data._id ? data : r))); }
    catch (err) { setReviewError(err.response?.data?.error || 'Unable to update the review'); }
  };
  const [tab, setTab] = useState('agenda');
  const [events, setEvents] = useState([]);
  const [users, setUsers] = useState([]);
  const [reservations, setReservations] = useState([]);
  const [selectedUser, setSelectedUser] = useState(null);
  const [selectedReservation, setSelectedReservation] = useState(null);
  const [donations, setDonations] = useState([]);
  const [selectedEvent, setSelectedEvent] = useState(null);
  const [selectedEventReservations, setSelectedEventReservations] = useState([]);
  const [editingEvent, setEditingEvent] = useState(null);
  const [showCreateEvent, setShowCreateEvent] = useState(false);
  const [newEvent, setNewEvent] = useState({
    name: '', date: '', price: '', max_capacity: '', type: 'public', duration: 90
  });
  const [presetLocations, setPresetLocations] = useState([]);
  const [newEventLocation, setNewEventLocation] = useState(null); // selected preset id
  const [newEventCustomPlace, setNewEventCustomPlace] = useState(null); // { name, address, lat, lng }
  const [editingEventLocation, setEditingEventLocation] = useState(null); // selected preset id
  const [editingEventCustomPlace, setEditingEventCustomPlace] = useState(null); // { name, address, lat, lng }
  const [invoices, setInvoices] = useState([]);
  const [selectedInvoice, setSelectedInvoice] = useState(null);
  const [showCreateInvoice, setShowCreateInvoice] = useState(false);
  const [newInvoice, setNewInvoice] = useState({ name: '', email: '', amount: '', description: '' });
  const [copiedInvoiceId, setCopiedInvoiceId] = useState(null);

  const loadData = useCallback(async () => {
    try {
      const [eventsRes, usersRes, reservationsRes, donationsRes, invoicesRes] = await Promise.all([
        api.get('/admin/events'),
        api.get('/users'),
        api.get('/reservations'),
        api.get('/donations'),
        api.get('/invoices')
      ]);
      setEvents(eventsRes.data);
      setSelectedEvent(previous => previous ? eventsRes.data.find(event => event._id === previous._id) || null : null);
      setUsers(usersRes.data);
      setReservations(reservationsRes.data);
      setDonations(donationsRes.data);
      setInvoices(invoicesRes.data);
    } catch (err) {
      console.error('Error loading data:', err);
    }
  }, []);

  useEffect(() => { loadData(); }, [loadData]);

  useEffect(() => {
    api.get('/private-bookings/locations').then(res => setPresetLocations(res.data)).catch(() => {});
  }, []);

  // Auto-open event from ?event= query param
  useEffect(() => {
    const eventId = new URLSearchParams(location.search).get('event');
    if (!eventId || events.length === 0) return;
    const match = events.find(e => e._id === eventId);
    if (match) {
      setSelectedEvent(match);
      setSelectedEventReservations(reservations.filter(r => r.event?._id === match._id && !r.cancelled));
    }
  }, [location.search, events, reservations]);

  const calendarEvents = events.map(e => ({
    id: e._id,
    title: `${e.cancellationState === 'cancelled' ? '[Cancelled] ' : e.cancellationState === 'cancelling' ? '[Cancelling] ' : ''}${e.name} (${e.type})`,
    start: new Date(e.date),
    end: new Date(new Date(e.date).getTime() + (e.duration || 90) * 60 * 1000),
    resource: e
  }));

  const syncCalendar = async (eventId, source) => {
    if(source && !window.confirm(`Keep the ${source === 'google' ? 'Google' : 'website'} version? Customers will be notified if schedule or location changes.`)) return;
    setSyncBusy(true);
    try {
      if(eventId) {
        const {data}=await api.post(`/admin/events/${eventId}/sync`,{source});
        setSelectedEvent(data);setSyncMessage(data.syncError || `Event sync: ${data.syncStatus}`);
      } else {
        const {data}=await api.post('/google-calendar/sync');
        setSyncMessage(data.error || (data.lastSyncedAt ? `Last synchronized: ${new Date(data.lastSyncedAt).toLocaleString()}` : 'Sync is running or the calendar needs connection.'));
      }
      await loadData();
    } catch(err) {setSyncMessage(err.response?.data?.error || 'Unable to synchronize');}
    finally {setSyncBusy(false);}
  };
  useEffect(() => { const timer=setInterval(loadData,60000); return () => clearInterval(timer); },[loadData]);

  const handleCreateEvent = async (e) => {
    e.preventDefault();
    const resolvedLocation = newEventLocation
      ? presetLocations.find(l => l.id === newEventLocation)
      : newEventCustomPlace || undefined;
    try {
      await api.post('/events', {
        ...newEvent,
        date: new Date(newEvent.date).toISOString(),
        price: parseFloat(newEvent.price),
        max_capacity: parseInt(newEvent.max_capacity),
        duration: parseInt(newEvent.duration),
        ...(resolvedLocation ? { location: { name: resolvedLocation.name, address: resolvedLocation.address, lat: resolvedLocation.lat || null, lng: resolvedLocation.lng || null } } : {})
      });
      setShowCreateEvent(false);
      setNewEvent({ name: '', date: '', price: '', max_capacity: '', type: 'public', duration: 90 });
      setNewEventLocation(null);
      setNewEventCustomPlace(null);
      loadData();
    } catch (err) {
      alert(err.response?.data?.error || 'Error creating event');
    }
  };

  const handleSelectSlot = ({ start }) => {
    setNewEvent(prev => ({
      ...prev,
      date: moment(start).format('YYYY-MM-DDTHH:mm')
    }));
    setShowCreateEvent(true);
  };

  const handleSelectEvent = (calEvent) => {
    const event = calEvent.resource;
    setSelectedEvent(event);
    // Find reservations for this event
    const eventReservations = reservations.filter(r => r.event?._id === event._id && !r.cancelled);
    setSelectedEventReservations(eventReservations);
  };

  const handleEditEvent = () => {
    setEditingEvent({
      name: selectedEvent.name,
      date: moment(selectedEvent.date).format('YYYY-MM-DDTHH:mm'),
      price: selectedEvent.price,
      max_capacity: selectedEvent.max_capacity,
      duration: selectedEvent.duration || 90,
      type: selectedEvent.type
    });
    setEditingEventLocation(null);
    setEditingEventCustomPlace(selectedEvent.location?.name ? { ...selectedEvent.location } : null);
  };

  const handleSaveEvent = async (e) => {
    e.preventDefault();
    const resolvedLocation = editingEventLocation
      ? presetLocations.find(l => l.id === editingEventLocation)
      : editingEventCustomPlace || undefined;
    try {
      const updated = await api.put(`/events/${selectedEvent._id}`, {
        ...editingEvent,
        date: new Date(editingEvent.date).toISOString(),
        price: parseFloat(editingEvent.price),
        max_capacity: parseInt(editingEvent.max_capacity),
        duration: parseInt(editingEvent.duration),
        location: resolvedLocation
          ? { name: resolvedLocation.name, address: resolvedLocation.address, lat: resolvedLocation.lat || null, lng: resolvedLocation.lng || null }
          : null
      });
      setSelectedEvent(updated.data);
      setEditingEvent(null);
      setEditingEventLocation(null);
      setEditingEventCustomPlace(null);
      loadData();
    } catch (err) {
      alert(err.response?.data?.error || 'Error updating event');
    }
  };

  const [eventActionBusy, setEventActionBusy] = useState(false);
  const handleEventAction = async (eventId, remove = false) => {
    if (!window.confirm(`${remove ? 'Delete' : 'Cancel'} this event? All collected payments will be fully refunded and customers notified. Credit bookings get their credit back. ${remove ? 'The event will be removed from the active dashboard; payment history is retained.' : 'The event remains visible as cancelled.'}`)) return;
    setEventActionBusy(true);
    try {
      const { data } = remove ? await api.delete(`/events/${eventId}`) : await api.post(`/events/${eventId}/cancel`);
      if (data.cancellationError) alert(data.cancellationError);
      setSelectedEvent(data.deletedAt ? null : data);
      setSelectedEventReservations([]);
      await loadData();
    } catch (err) { alert(err.response?.data?.error || 'Unable to cancel event'); }
    finally { setEventActionBusy(false); }
  };

  const handleUserClick = async (userId) => {
    try {
      const res = await api.get(`/users/${userId}`);
      setSelectedUser(res.data);
    } catch (err) {
      console.error(err);
    }
  };

  const handleReservationClick = async (reservationId) => {
    try {
      const res = await api.get(`/reservations/${reservationId}`);
      setSelectedReservation(res.data);
    } catch (err) {
      console.error(err);
    }
  };

  const formatDate = (date) => {
    return new Date(date).toLocaleDateString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric',
      hour: '2-digit', minute: '2-digit'
    });
  };

  return (
    <div>
      <section style={{ marginBottom: 20 }}>
        <h2>Google Calendar availability</h2>
        <p>Connection: {calendarStatus}</p>
        <button className="btn btn-primary" onClick={connectCalendar}>Connect / reconnect Google Calendar</button>{' '}
        <button className="btn" onClick={refreshCalendar}>Check connection</button>{' '}
        <button className="btn" onClick={async () => { if (window.confirm('Disconnect website availability? Private checkout will be unavailable.')) { await api.post('/google-calendar/disconnect'); refreshCalendar(); } }}>Disconnect</button>
        <p>Linked events synchronize every minute. Reconnect Google Calendar if event permissions are missing.</p>
        <button className="btn" disabled={syncBusy} onClick={() => syncCalendar()}>{syncBusy ? 'Synchronizing…' : 'Sync now and refresh events'}</button>
        {syncMessage && <p role="status">{syncMessage}</p>}
      </section>
      <h1>Admin Dashboard</h1>
      <AvailabilityManager />
      <section>
        <h2>Booking requests</h2>
        {requestError && <p role="alert">{requestError}</p>}
        <button className="btn" onClick={refreshRequests}>Refresh requests</button>
        {bookingRequests.length === 0 && <p>No booking requests yet.</p>}
        {bookingRequests.map(request => <div key={request._id} style={{ border: '1px solid #999', padding: 16, margin: '12px 0', background: new URLSearchParams(location.search).get('request') === request._id ? '#fff3cd' : undefined }}>
          <strong>{request.customer.name} — {request.eventDeleted ? 'deleted' : ['cancelled', 'cancelling'].includes(request.eventCancellationState) ? request.eventCancellationState : request.status}</strong>
          <p>{request.autoApproved && <strong>Test card auto-approved. </strong>}{request.customer.email} | {request.customer.phone}</p>
          <p>{new Date(request.start).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })} San Francisco time — {request.duration} hours, {request.tentCount} tent(s)</p>
          <p>{request.location?.name === 'Custom address' ? <><strong>Custom address:</strong> {request.location.address}</> : <>{request.location?.name} — {request.location?.address}</>}
            {' '}<a href={`https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(Number.isFinite(request.location?.lat) && Number.isFinite(request.location?.lng) ? `${request.location.lat},${request.location.lng}` : request.location?.address || request.location?.name || '')}`} target="_blank" rel="noreferrer">(map)</a></p>
          {request.tipCents > 0 && !request.tipPaidAt
            ? <p>Session ${((request.sessionAmountCents ?? request.amountCents) / 100).toFixed(2)} + tip at checkout ${(request.tipCents / 100).toFixed(2)} = <strong>${(request.amountCents / 100).toFixed(2)}</strong></p>
            : <p>Session <strong>${(request.amountCents / 100).toFixed(2)}</strong></p>}
          {request.tipPaidAt && <p><strong>Tip after session: ${(request.tipCents / 100).toFixed(2)}</strong> (paid {new Date(request.tipPaidAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })})</p>}
          {request.completedAt && !request.tipPaidAt && <p>Completed{request.tipLinkSentAt && <> · tip link sent {new Date(request.tipLinkSentAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })}</>}{request.tipLinkSentAt && !request.tipLinkActive && ' (expired)'}</p>}
          {request.eventInfo?.occasion && <div style={{ background: '#f9fafb', borderLeft: '3px solid #999', padding: '8px 12px', margin: '8px 0' }}>
            <p><strong>{request.eventInfo.occasionType}</strong> · {request.eventInfo.groupSize} people{request.eventInfo.heardAbout && <> · heard via {request.eventInfo.heardAbout}</>}</p>
            <p style={{ whiteSpace: 'pre-wrap' }}>{request.eventInfo.occasion}</p>
            {request.eventInfo.notes && <p style={{ whiteSpace: 'pre-wrap' }}><em>Anything else:</em> {request.eventInfo.notes}</p>}
          </div>}
          <p>Respond by {new Date(request.deadline).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })} San Francisco time</p>
          {request.lastError && <p role="alert">{request.lastError}</p>}
          {request.status === 'confirmed' && !request.eventDeleted && !['cancelled', 'cancelling'].includes(request.eventCancellationState) && <button className="btn btn-danger" onClick={async () => {
            try {
              const { data } = await api.get('/admin/events');
              setEvents(data);
              const event = data.find(e => e._id === request._id);
              if (event) { setSelectedEvent(event); setSelectedEventReservations(reservations.filter(r => r.event?._id === event._id && !r.cancelled)); }
              else setRequestError('Event is no longer active. Refresh requests.');
            } catch { setRequestError('Unable to load event'); }
          }}>Open event to cancel</button>}
          {request.status === 'confirmed' && !request.eventDeleted && !['cancelled', 'cancelling'].includes(request.eventCancellationState)
            && new Date(request.start).getTime() + request.duration * 3600000 <= Date.now() && !request.tipPaidAt && !(request.tipCents > 0)
            && <>{' '}<button className="btn btn-primary" disabled={!!deciding} onClick={() => sendTipLink(request)}>{request.tipLinkSentAt ? 'Resend tip link' : 'Mark complete & send tip link'}</button>
              {' '}<button className="btn" disabled={!!deciding} onClick={() => shareTipLink(request)}>Copy / share tip link</button>
              {tipLinkNote[request._id] && <p role="status">{tipLinkNote[request._id]}</p>}</>}
          {request.status === 'pending' && <>
            <button className="btn btn-primary" disabled={!!deciding} onClick={() => decideRequest(request._id, 'approve')}>Approve and collect payment</button>{' '}
            <button className="btn btn-danger" disabled={!!deciding} onClick={() => decideRequest(request._id, 'deny')}>Deny and release payment hold</button>
          </>}
        </div>)}
      </section>

      <section>
        <h2>Session reviews</h2>
        <p>Left by private-session guests on the tip page. Approved 5-star reviews with text appear on the homepage.</p>
        {reviewError && <p role="alert">{reviewError}</p>}
        <button className="btn" onClick={refreshSessionReviews}>Refresh reviews</button>
        {sessionReviews.length === 0 && <p>No session reviews yet.</p>}
        {sessionReviews.map(review => <div key={review._id} style={{ border: '1px solid #999', padding: 16, margin: '12px 0' }}>
          <strong>{review.name}</strong> — <span aria-label={`${review.rating} out of 5 stars`}>{'★'.repeat(review.rating)}{'☆'.repeat(5 - review.rating)}</span>
          {review.rating <= 3 && <em> (private feedback)</em>}
          <p style={{ whiteSpace: 'pre-wrap' }}>{review.text || <em>No written review.</em>}</p>
          <p>{new Date(review.createdAt).toLocaleString('en-US', { timeZone: 'America/Los_Angeles' })}</p>
          <label><input type="checkbox" checked={!!review.approved} onChange={e => setReviewApproved(review, e.target.checked)} /> Approved</label>
        </div>)}
      </section>

      <div className="admin-tabs">
        <button className={`admin-tab ${tab === 'agenda' ? 'active' : ''}`} onClick={() => setTab('agenda')}>
          Agenda
        </button>
        <button className={`admin-tab ${tab === 'calendar' ? 'active' : ''}`} onClick={() => setTab('calendar')}>
          Calendar
        </button>
        <button className={`admin-tab ${tab === 'users' ? 'active' : ''}`} onClick={() => setTab('users')}>
          Users ({users.length})
        </button>
        <button className={`admin-tab ${tab === 'reservations' ? 'active' : ''}`} onClick={() => setTab('reservations')}>
          Reservations ({reservations.length})
        </button>
        <button className={`admin-tab ${tab === 'donations' ? 'active' : ''}`} onClick={() => setTab('donations')}>
          Donations ({donations.length})
        </button>
        <button className={`admin-tab ${tab === 'invoices' ? 'active' : ''}`} onClick={() => setTab('invoices')}>
          Invoices ({invoices.length})
        </button>
      </div>

      {/* AGENDA TAB */}
      {tab === 'agenda' && (
        <div>
          <button className="btn btn-primary" style={{ marginBottom: 16 }} onClick={() => setShowCreateEvent(true)}>
            + Create Event
          </button>
          <table style={{ width: '100%', borderCollapse: 'collapse' }}>
            <thead>
              <tr style={{ borderBottom: '2px solid #e5e7eb', textAlign: 'left' }}>
                <th style={{ padding: '10px 12px', color: '#BA160C' }}>Date</th>
                <th style={{ padding: '10px 12px', color: '#BA160C' }}>Time</th>
                <th style={{ padding: '10px 12px', color: '#BA160C' }}>Event</th>
                <th style={{ padding: '10px 12px', color: '#BA160C' }}>Type</th>
                <th style={{ padding: '10px 12px', color: '#BA160C', textAlign: 'center' }}>Capacity</th>
                <th style={{ padding: '10px 12px', color: '#BA160C', textAlign: 'right' }}>Price</th>
              </tr>
            </thead>
            <tbody>
              {events.length === 0 ? (
                <tr><td colSpan={6} style={{ padding: 16, color: '#6b7280' }}>No events</td></tr>
              ) : (
                events.map(e => {
                  const activeCount = reservations.filter(r => r.event?._id === e._id && !r.cancelled).length;
                  return (
                    <tr
                      key={e._id}
                      onClick={() => {
                        setSelectedEvent(e);
                        setSelectedEventReservations(reservations.filter(r => r.event?._id === e._id && !r.cancelled));
                      }}
                      style={{ borderBottom: '1px solid #e5e7eb', cursor: 'pointer', transition: 'background 0.2s' }}
                      onMouseEnter={ev => ev.currentTarget.style.background = '#f9fafb'}
                      onMouseLeave={ev => ev.currentTarget.style.background = ''}
                    >
                      <td style={{ padding: '10px 12px' }}>{moment(e.date).format('MMM D, YYYY')}</td>
                      <td style={{ padding: '10px 12px' }}>{moment(e.date).format('h:mm A')}</td>
                      <td style={{ padding: '10px 12px', fontWeight: 500 }}>{e.name}{e.cancellationState === 'cancelled' ? ' — Cancelled' : e.cancellationState === 'cancelling' ? ' — Cancelling' : ''}</td>
                      <td style={{ padding: '10px 12px' }}>
                        <span className={`badge ${e.type === 'public' ? 'badge-public' : 'badge-private'}`}>{e.type}</span>
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'center', color: activeCount >= e.max_capacity ? '#dc2626' : '#6b7280' }}>
                        {activeCount}/{e.max_capacity}
                      </td>
                      <td style={{ padding: '10px 12px', textAlign: 'right', color: '#059669', fontWeight: 600 }}>
                        ${e.price}
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      )}

      {/* CALENDAR TAB */}
      {tab === 'calendar' && (
        <div>
          <button className="btn btn-primary" style={{ marginBottom: 16 }} onClick={() => setShowCreateEvent(true)}>
            + Create Event
          </button>
          <div style={{ height: 600 }}>
            <Calendar
              localizer={localizer}
              events={calendarEvents}
              startAccessor="start"
              endAccessor="end"
              selectable
              onSelectSlot={handleSelectSlot}
              onSelectEvent={handleSelectEvent}
              onDoubleClickEvent={handleSelectEvent}
              components={{
                month: {
                  event: ({ event }) => (
                    <span>
                      <strong>{moment(event.start).format('h:mm A')}</strong> {event.title}
                    </span>
                  )
                }
              }}
              style={{ height: '100%' }}
            />
          </div>
        </div>
      )}

      {/* USERS TAB */}
      {tab === 'users' && (
        <ul className="admin-list">
          {users.map(user => (
            <li key={user._id} onClick={() => handleUserClick(user._id)}>
              <div>
                <strong>{user.name}</strong>
                <span style={{ color: '#6b7280', marginLeft: 12 }}>{user.email}</span>
              </div>
              <div>
                <span className="badge badge-active">{user.credits} credits</span>
              </div>
            </li>
          ))}
          {users.length === 0 && <p style={{ color: '#6b7280', padding: 16 }}>No users yet</p>}
        </ul>
      )}

      {/* RESERVATIONS TAB */}
      {tab === 'reservations' && (
        <ul className="admin-list">
          {reservations.map(res => (
            <li key={res._id} onClick={() => handleReservationClick(res._id)}>
              <div>
                <strong>{res.event?.name || 'Unknown Event'}</strong>
                <span style={{ color: '#6b7280', marginLeft: 12 }}>{res.user?.name || 'Unknown User'}</span>
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <span className={`badge ${res.event?.type === 'public' ? 'badge-public' : 'badge-private'}`}>
                  {res.event?.type}
                </span>
                <span className={`badge ${res.cancelled ? 'badge-cancelled' : 'badge-active'}`}>
                  {res.cancelled ? 'Cancelled' : 'Active'}
                </span>
              </div>
            </li>
          ))}
          {reservations.length === 0 && <p style={{ color: '#6b7280', padding: 16 }}>No reservations yet</p>}
        </ul>
      )}

      {/* DONATIONS TAB */}
      {tab === 'donations' && (
        <ul className="admin-list">
          {donations.map(d => (
            <li key={d._id} onClick={() => d.user && handleUserClick(d.user._id)} style={{ cursor: d.user ? 'pointer' : 'default' }}>
              <div>
                <strong style={{ color: '#059669' }}>${d.amount}</strong>
                <span style={{ color: '#6b7280', marginLeft: 12 }}>{d.user?.name || 'Unknown'}</span>
                <span style={{ color: '#6b7280', marginLeft: 8 }}>{d.user?.email}</span>
              </div>
              <span style={{ color: '#6b7280', fontSize: '0.85rem' }}>{formatDate(d.date)}</span>
            </li>
          ))}
          {donations.length === 0 && <p style={{ color: '#6b7280', padding: 16 }}>No donations yet</p>}
        </ul>
      )}

      {/* INVOICES TAB */}
      {tab === 'invoices' && (
        <div>
          <button className="btn btn-primary" style={{ marginBottom: 16 }} onClick={() => setShowCreateInvoice(true)}>
            + Create Invoice
          </button>
          <ul className="admin-list">
            {invoices.map(inv => (
              <li key={inv._id} onClick={() => setSelectedInvoice(inv)}>
                <div>
                  <strong style={{ color: '#059669' }}>${inv.amount.toFixed(2)}</strong>
                  <span style={{ color: '#6b7280', marginLeft: 12 }}>{inv.user?.name || 'Unknown'}</span>
                  <span style={{ color: '#6b7280', marginLeft: 8 }}>{inv.user?.email}</span>
                </div>
                <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                  <span className={`badge ${inv.cancelled ? 'badge-cancelled' : inv.paid ? 'badge-active' : 'badge-private'}`}>
                    {inv.cancelled ? 'Cancelled' : inv.paid ? 'Paid' : 'Unpaid'}
                  </span>
                  <span style={{ color: '#6b7280', fontSize: '0.85rem' }}>{formatDate(inv.date_created)}</span>
                </div>
              </li>
            ))}
            {invoices.length === 0 && <p style={{ color: '#6b7280', padding: 16 }}>No invoices yet</p>}
          </ul>
        </div>
      )}

      {/* CREATE INVOICE MODAL */}
      {showCreateInvoice && (
        <div className="modal-overlay" onClick={() => setShowCreateInvoice(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowCreateInvoice(false)}>×</button>
            <h2>Create Invoice</h2>
            <form onSubmit={async (e) => {
              e.preventDefault();
              const invoiceData = {
                name: newInvoice.name,
                email: newInvoice.email,
                amount: parseFloat(newInvoice.amount),
                description: newInvoice.description
              };
              setShowCreateInvoice(false);
              setNewInvoice({ name: '', email: '', amount: '', description: '' });
              try {
                await api.post('/invoices', invoiceData);
                loadData();
              } catch (err) {
                alert(err.response?.data?.error || 'Error creating invoice');
              }
            }}>
              <div className="form-group">
                <label>Name</label>
                <input type="text" value={newInvoice.name} onChange={e => setNewInvoice({ ...newInvoice, name: e.target.value })} required />
              </div>
              <div className="form-group">
                <label>Email</label>
                <input type="email" value={newInvoice.email} onChange={e => setNewInvoice({ ...newInvoice, email: e.target.value })} required />
              </div>
              <div className="form-group">
                <label>Amount ($)</label>
                <input type="number" step="0.01" min="0.01" value={newInvoice.amount} onChange={e => setNewInvoice({ ...newInvoice, amount: e.target.value })} required />
              </div>
              <div className="form-group">
                <label>Description (optional)</label>
                <textarea value={newInvoice.description} onChange={e => setNewInvoice({ ...newInvoice, description: e.target.value })} rows={3} style={{ width: '100%', resize: 'vertical' }} placeholder="What is this invoice for?" />
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Create & Send Invoice</button>
            </form>
          </div>
        </div>
      )}

      {/* INVOICE DETAIL MODAL */}
      {selectedInvoice && (
        <div className="modal-overlay" onClick={() => setSelectedInvoice(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedInvoice(null)}>×</button>
            <h2>Invoice Details</h2>
            <div className="detail-row">
              <span className="detail-label">Status</span>
              <span className={`badge ${selectedInvoice.cancelled ? 'badge-cancelled' : selectedInvoice.paid ? 'badge-active' : 'badge-private'}`}>
                {selectedInvoice.cancelled ? 'Cancelled' : selectedInvoice.paid ? 'Paid' : 'Unpaid'}
              </span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Amount</span>
              <span className="detail-value" style={{ color: '#059669', fontWeight: 600 }}>${selectedInvoice.amount.toFixed(2)}</span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Name</span>
              <span className="detail-value">{selectedInvoice.user?.name}</span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Email</span>
              <span className="detail-value">{selectedInvoice.user?.email}</span>
            </div>
            {selectedInvoice.description && (
              <div className="detail-row">
                <span className="detail-label">Description</span>
                <span className="detail-value">{selectedInvoice.description}</span>
              </div>
            )}
            <div className="detail-row">
              <span className="detail-label">Date Created</span>
              <span className="detail-value">{formatDate(selectedInvoice.date_created)}</span>
            </div>
            {selectedInvoice.paid && selectedInvoice.date_paid && (
              <div className="detail-row">
                <span className="detail-label">Date Paid</span>
                <span className="detail-value" style={{ color: '#059669' }}>{formatDate(selectedInvoice.date_paid)}</span>
              </div>
            )}
            {selectedInvoice.stripe_payment_id && (
              <div className="detail-row">
                <span className="detail-label">Stripe ID</span>
                <span className="detail-value" style={{ fontSize: '0.85rem', wordBreak: 'break-all' }}>{selectedInvoice.stripe_payment_id}</span>
              </div>
            )}

            <button
              className="btn btn-secondary"
              style={{ width: '100%', marginTop: 16 }}
              onClick={() => {
                const url = `${window.location.origin}/invoice/${selectedInvoice._id}`;
                navigator.clipboard.writeText(url);
                setCopiedInvoiceId(selectedInvoice._id);
                setTimeout(() => setCopiedInvoiceId(null), 2000);
              }}
            >
              {copiedInvoiceId === selectedInvoice._id ? 'Copied!' : 'Copy Payment Link'}
            </button>

            {!selectedInvoice.paid && !selectedInvoice.cancelled && (
              <button
                className="btn btn-danger"
                style={{ width: '100%', marginTop: 8 }}
                onClick={async () => {
                  if (!window.confirm('Are you sure you want to cancel this invoice?')) return;
                  try {
                    await api.post(`/invoices/${selectedInvoice._id}/cancel`);
                    setSelectedInvoice(null);
                    loadData();
                  } catch (err) {
                    alert(err.response?.data?.error || 'Error cancelling invoice');
                  }
                }}
              >
                Cancel Invoice
              </button>
            )}
          </div>
        </div>
      )}

      {/* CREATE EVENT MODAL */}
      {showCreateEvent && (
        <div className="modal-overlay" onClick={() => setShowCreateEvent(false)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setShowCreateEvent(false)}>×</button>
            <h2>Create Event</h2>
            <form onSubmit={handleCreateEvent}>
              <div className="form-group">
                <label>Event Name</label>
                <input type="text" value={newEvent.name} onChange={e => setNewEvent({ ...newEvent, name: e.target.value })} required />
              </div>
              <div className="form-group">
                <label>Date & Time</label>
                <input type="datetime-local" value={newEvent.date} onChange={e => setNewEvent({ ...newEvent, date: e.target.value })} required />
              </div>
              <div className="form-group">
                <label>Duration (minutes)</label>
                <input type="number" value={newEvent.duration} onChange={e => setNewEvent({ ...newEvent, duration: e.target.value })} required />
              </div>
              <div className="form-group">
                <label>Price ($)</label>
                <input type="number" step="0.01" value={newEvent.price} onChange={e => setNewEvent({ ...newEvent, price: e.target.value })} required />
              </div>
              <div className="form-group">
                <label>Max Capacity</label>
                <input type="number" value={newEvent.max_capacity} onChange={e => setNewEvent({ ...newEvent, max_capacity: e.target.value })} required />
              </div>
              <div className="form-group">
                <label>Type</label>
                <select value={newEvent.type} onChange={e => setNewEvent({ ...newEvent, type: e.target.value })}>
                  <option value="public">Public</option>
                  <option value="private">Private</option>
                </select>
              </div>
              <div className="form-group">
                <label>Location (optional)</label>
                <LocationPicker
                  locations={presetLocations}
                  selectedLocation={newEventLocation}
                  onSelect={(id) => { setNewEventLocation(id); setNewEventCustomPlace(null); }}
                  customPlace={newEventCustomPlace}
                  onCustomPlace={(place) => { setNewEventCustomPlace(place); setNewEventLocation(null); }}
                />
              </div>
              <button type="submit" className="btn btn-primary" style={{ width: '100%' }}>Create Event</button>
            </form>
          </div>
        </div>
      )}

      {/* EVENT DETAIL MODAL */}
      {selectedEvent && (
        <div className="modal-overlay" onClick={() => { setSelectedEvent(null); setEditingEvent(null); }}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <button className="modal-close" onClick={() => { setSelectedEvent(null); setEditingEvent(null); }}>×</button>
            <h2>Event Details</h2>

            {editingEvent ? (
              <form onSubmit={handleSaveEvent}>
                <div className="form-group">
                  <label>Event Name</label>
                  <input type="text" value={editingEvent.name} onChange={e => setEditingEvent({ ...editingEvent, name: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>Date & Time</label>
                  <input type="datetime-local" value={editingEvent.date} onChange={e => setEditingEvent({ ...editingEvent, date: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>Duration (minutes)</label>
                  <input type="number" value={editingEvent.duration} onChange={e => setEditingEvent({ ...editingEvent, duration: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>Price ($)</label>
                  <input type="number" step="0.01" value={editingEvent.price} onChange={e => setEditingEvent({ ...editingEvent, price: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>Max Capacity</label>
                  <input type="number" value={editingEvent.max_capacity} onChange={e => setEditingEvent({ ...editingEvent, max_capacity: e.target.value })} required />
                </div>
                <div className="form-group">
                  <label>Type</label>
                  <select value={editingEvent.type} onChange={e => setEditingEvent({ ...editingEvent, type: e.target.value })}>
                    <option value="public">Public</option>
                    <option value="private">Private</option>
                  </select>
                </div>
                <div className="form-group">
                  <label>Location (optional)</label>
                  <LocationPicker
                    locations={presetLocations}
                    selectedLocation={editingEventLocation}
                    onSelect={(id) => { setEditingEventLocation(id); setEditingEventCustomPlace(null); }}
                    customPlace={editingEventCustomPlace}
                    onCustomPlace={(place) => { setEditingEventCustomPlace(place); setEditingEventLocation(null); }}
                  />
                </div>
                <div style={{ display: 'flex', gap: 8 }}>
                  <button type="submit" className="btn btn-primary" style={{ flex: 1 }}>Save</button>
                  <button type="button" className="btn btn-secondary" style={{ flex: 1 }} onClick={() => setEditingEvent(null)}>Cancel</button>
                </div>
              </form>
            ) : (
              <>
                <div className="detail-row">
                  <span className="detail-label">Name</span>
                  <span className="detail-value">{selectedEvent.name}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Date</span>
                  <span className="detail-value">{formatDate(selectedEvent.date)}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Duration</span>
                  <span className="detail-value">{selectedEvent.duration || 90} min</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Type</span>
                  <span className={`badge ${selectedEvent.type === 'public' ? 'badge-public' : 'badge-private'}`}>
                    {selectedEvent.type}
                  </span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Price</span>
                  <span className="detail-value">${selectedEvent.price}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Active Reservations</span>
                  <span className="detail-value">{selectedEventReservations.length}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Max Capacity</span>
                  <span className="detail-value">{selectedEvent.max_capacity}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Status</span>
                  <span className={`badge ${selectedEvent.booked ? 'badge-cancelled' : 'badge-active'}`}>
                    {selectedEvent.cancellationState === 'cancelled' ? 'Cancelled' : selectedEvent.cancellationState === 'cancelling' ? 'Cancelling' : selectedEvent.booked ? 'Booked' : 'Available'}
                  </span>
                </div>

                {selectedEvent.location?.name && (
                  <>
                    <div className="detail-row">
                      <span className="detail-label">Location</span>
                      <span className="detail-value">{selectedEvent.location.name}</span>
                    </div>
                    <div className="detail-row">
                      <span className="detail-label">Address</span>
                      <span className="detail-value">{selectedEvent.location.address}</span>
                    </div>
                    <div style={{ marginTop: 12, borderRadius: 8, overflow: 'hidden' }}>
                      <iframe
                        title="Event Location"
                        width="100%"
                        height="200"
                        style={{ border: 0, display: 'block' }}
                        loading="lazy"
                        src={`https://maps.google.com/maps?q=${encodeURIComponent(selectedEvent.location.address)}&output=embed`}
                      />
                    </div>
                  </>
                )}

                <section>
                  <h3>Google Calendar synchronization</h3>
                  <p>Status: {selectedEvent.syncStatus || 'unlinked'}</p>
                  {selectedEvent.syncError && <p role="alert">{selectedEvent.syncError}</p>}
                  {!['cancelling','cancelled'].includes(selectedEvent.cancellationState) && <>
                    <button className="btn" disabled={syncBusy} onClick={() => syncCalendar(selectedEvent._id)}>{selectedEvent.syncEnabled ? 'Retry event sync' : 'Connect this event to Google'}</button>
                    {selectedEvent.syncStatus === 'conflict' && <>
                      <button className="btn" disabled={syncBusy} onClick={() => syncCalendar(selectedEvent._id,'website')}>Keep website version</button>
                      <button className="btn" disabled={syncBusy} onClick={() => syncCalendar(selectedEvent._id,'google')}>Keep Google version</button>
                    </>}
                  </>}
                </section>
                <button className="btn btn-primary" style={{ width: '100%', marginTop: 16 }} disabled={eventActionBusy || ['cancelling','cancelled'].includes(selectedEvent.cancellationState)} onClick={handleEditEvent}>
                  Edit Event
                </button>

                {selectedEventReservations.length > 0 && (
                  <>
                    <h3 style={{ color: '#BA160C', marginTop: 20, marginBottom: 12 }}>Registrants</h3>
                    <ul className="admin-list">
                      {selectedEventReservations.map(res => (
                        <li key={res._id} style={{ cursor: 'default' }}>
                          <div>
                            <strong>{res.user?.name || 'Unknown'}</strong>
                            <span style={{ color: '#6b7280', marginLeft: 8 }}>{res.user?.email}</span>
                          </div>
                          <span style={{ color: '#6b7280', fontSize: '0.85rem' }}>{formatDate(res.date_created)}</span>
                        </li>
                      ))}
                    </ul>
                  </>
                )}

                {selectedEvent.cancellationError && <p role="alert">{selectedEvent.cancellationError}</p>}
                <button className="btn btn-danger" style={{ width: '100%', marginTop: 8 }} disabled={eventActionBusy || (selectedEvent.cancellationState === 'cancelled' && !selectedEvent.cancellationError)} onClick={() => handleEventAction(selectedEvent._id)}>
                  {eventActionBusy ? 'Processing…' : selectedEvent.cancellationState === 'cancelling' || selectedEvent.cancellationError ? 'Retry cancellation' : 'Cancel Event — full refund'}
                </button>
                <button className="btn btn-danger" style={{ width: '100%', marginTop: 8 }} disabled={eventActionBusy} onClick={() => handleEventAction(selectedEvent._id, true)}>Delete Event — full refund</button>

              </>
            )}
          </div>
        </div>
      )}

      {/* USER DETAIL MODAL */}
      {selectedUser && (
        <div className="modal-overlay" onClick={() => setSelectedUser(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedUser(null)}>×</button>
            <h2>User Details</h2>
            <div className="detail-row">
              <span className="detail-label">Name</span>
              <span className="detail-value">{selectedUser.name}</span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Email</span>
              <span className="detail-value">{selectedUser.email}</span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Credits</span>
              <span className="detail-value">{selectedUser.credits}</span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Signed Waiver</span>
              <span className="detail-value" style={{ color: selectedUser.signedWaiver ? '#059669' : '#dc2626' }}>
                {selectedUser.signedWaiver ? 'Yes' : 'No'}
              </span>
            </div>
            <h3 style={{ color: '#BA160C', marginTop: 20, marginBottom: 12 }}>Reservations</h3>
            {selectedUser.reservations?.length > 0 ? (
              <ul className="admin-list">
                {selectedUser.reservations.map(res => (
                  <li key={res._id} onClick={() => { setSelectedUser(null); handleReservationClick(res._id); }}>
                    <div>
                      <strong>{res.event?.name || 'Unknown'}</strong>
                      <span style={{ color: '#6b7280', marginLeft: 8 }}>{formatDate(res.date_created)}</span>
                    </div>
                    <span className={`badge ${res.cancelled ? 'badge-cancelled' : 'badge-active'}`}>
                      {res.cancelled ? 'Cancelled' : 'Active'}
                    </span>
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ color: '#6b7280' }}>No reservations</p>
            )}
            <h3 style={{ color: '#BA160C', marginTop: 20, marginBottom: 12 }}>Donations</h3>
            {selectedUser.donations?.length > 0 ? (
              <ul className="admin-list">
                {selectedUser.donations.map(d => (
                  <li key={d._id} style={{ cursor: 'default' }}>
                    <div>
                      <strong style={{ color: '#059669' }}>${d.amount}</strong>
                    </div>
                    <span style={{ color: '#6b7280', fontSize: '0.85rem' }}>{formatDate(d.date)}</span>
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ color: '#6b7280' }}>No donations</p>
            )}
          </div>
        </div>
      )}

      {/* RESERVATION DETAIL MODAL */}
      {selectedReservation && (
        <div className="modal-overlay" onClick={() => setSelectedReservation(null)}>
          <div className="modal" onClick={e => e.stopPropagation()}>
            <button className="modal-close" onClick={() => setSelectedReservation(null)}>×</button>
            <h2>Reservation Details</h2>
            <div className="detail-row">
              <span className="detail-label">Date Created</span>
              <span className="detail-value">{formatDate(selectedReservation.date_created)}</span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Status</span>
              <span className={`badge ${selectedReservation.cancelled ? 'badge-cancelled' : 'badge-active'}`}>
                {selectedReservation.cancelled ? 'Cancelled' : 'Active'}
              </span>
            </div>
            <h3 style={{ color: '#BA160C', marginTop: 20, marginBottom: 12 }}>Event</h3>
            <div className="detail-row">
              <span className="detail-label">Name</span>
              <span className="detail-value">{selectedReservation.event?.name}</span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Date</span>
              <span className="detail-value">{formatDate(selectedReservation.event?.date)}</span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Type</span>
              <span className={`badge ${selectedReservation.event?.type === 'public' ? 'badge-public' : 'badge-private'}`}>
                {selectedReservation.event?.type}
              </span>
            </div>
            <h3 style={{ color: '#BA160C', marginTop: 20, marginBottom: 12 }}>User</h3>
            <div className="detail-row">
              <span className="detail-label">Name</span>
              <span className="detail-value">{selectedReservation.user?.name}</span>
            </div>
            <div className="detail-row">
              <span className="detail-label">Email</span>
              <span className="detail-value">{selectedReservation.user?.email}</span>
            </div>
            <h3 style={{ color: '#BA160C', marginTop: 20, marginBottom: 12 }}>Payment</h3>
            {selectedReservation.payment ? (
              <>
                <div className="detail-row">
                  <span className="detail-label">Amount</span>
                  <span className="detail-value">${selectedReservation.payment.amount}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Date</span>
                  <span className="detail-value">{formatDate(selectedReservation.payment.date)}</span>
                </div>
                <div className="detail-row">
                  <span className="detail-label">Stripe ID</span>
                  <span className="detail-value" style={{ fontSize: '0.85rem', wordBreak: 'break-all' }}>
                    {selectedReservation.payment.stripe_payment_id}
                  </span>
                </div>
              </>
            ) : (
              <p style={{ color: '#6b7280' }}>No payment record</p>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

export default AdminDashboard;
