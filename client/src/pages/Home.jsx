import React, { useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import api from '../api';
import BookingDialog from '../components/BookingDialog';
import { PACKAGES, MIN_PRICE, money } from '../pricing';
import heroImg from '../images/site/hero_goldengate_group.jpg';
import tentImg from '../images/site/tent_sauna_goldengate.jpg';
import flyerImg from '../images/site/sauna_as_a_service_flyer.jpg';
import ajImg from '../images/site/aj_portrait.jpg';
import swimCrewImg from '../images/site/swim_crew_beach.jpg';
import communityImg from '../images/site/beach_community_dog.jpg';
import gInside from '../images/private_bookings/tent_inside.jpg';
import gSunrise from '../images/private_bookings/two_tents_sunrise.jpeg';
import gSquad from '../images/private_bookings/squad.jpeg';
import gCrew from '../images/gallery/crew_goldengate.jpg';
import gSunset from '../images/gallery/sunset_tent_beach.jpg';
import gDay from '../images/gallery/tent_goldengate_day.jpg';
import gDusk from '../images/gallery/tent_goldengate_dusk.jpg';
import gRinse from '../images/gallery/cold_rinse.jpg';
import gRobe from '../images/gallery/after_sauna_robe.jpg';
import gEmpty from '../images/gallery/inside_tent_empty.jpg';
import gRest from '../images/gallery/beach_rest_goldengate.jpg';
import gBackyard from '../images/gallery/backyard_plunge.jpg';
import gTwoGG from '../images/gallery/two_tents_goldengate.jpg';
import gWaves from '../images/gallery/tent_ocean_waves.jpg';
import gSunBall from '../images/gallery/tent_beach_sunset_sun.jpg';
import gSFRC from '../images/gallery/sf_running_co_tent.jpg';
import gVideo from '../images/gallery/sunset_plunge.mp4';
import gPoster from '../images/gallery/sunset_plunge_poster.jpg';
import '../styles/site.css';
import '../styles/site-extra.css';

const INSTAGRAM = 'https://www.instagram.com/saunamansf/';
const BOOK_LABEL = `Book a Private Session — from ${money(MIN_PRICE)}`;

const FAQ = [
  ['What should I bring?', 'Swimsuit, towel, warm layers and sandals.'],
  ['Do I have to plunge?', 'No, the cold dip is always optional.'],
  ['Where do you set up?', 'We come to your chosen location: backyards, rooftops, offices and private venues around the Bay Area.'],
  ['What about weather?', "We run in fog and wind; we'll reschedule for unsafe conditions."],
  ['Is there a waiver?', 'waiver'],
  ['How is a private session billed?', 'Hourly, with a 2-hour minimum: 1 Tent is $250/hour ($500 minimum), 2 Tents $350/hour ($700 minimum). Tips are optional and never added at checkout: after your session we send a link if you would like to tip the crew.'],
  ['What if we stay longer?', 'Extra time is billed at the hourly rate to the card on file, in hourly increments.'],
  ['How far ahead should I book?', 'Weekends fill first, so 1–2 weeks ahead is best.'],
];

function Stars({ count = 5, label }) {
  return <span className="x-stars" aria-label={label}>{'★'.repeat(count)}</span>;
}

const formatEventDate = date => new Date(date).toLocaleString('en-US', { timeZone: 'America/Los_Angeles', weekday: 'short', month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });

// Landing page from the approved Dec 2026 redesign. `bookingOnLoad` opens the private
// session booking dialog right away (used by /private); closing it there returns home.
function Home({ bookingOnLoad = false }) {
  const navigate = useNavigate();
  const [booking, setBooking] = useState({ open: bookingOnLoad, pkg: null });
  const [events, setEvents] = useState([]);
  const [reviews, setReviews] = useState([]);
  // Approved 5-star private-session reviews. Quoted, but kept out of the average (they are hand-picked).
  const [featured, setFeatured] = useState([]);

  useEffect(() => {
    api.get('/events?type=public')
      .then(res => {
        const cutoff = new Date(Date.now() - 4 * 60 * 60 * 1000);
        setEvents(res.data.filter(e => new Date(e.date) >= cutoff).sort((a, b) => new Date(a.date) - new Date(b.date)));
      })
      .catch(() => {});
    api.get('/reviews').then(res => setReviews(res.data)).catch(() => {});
    api.get('/session-reviews/featured').then(res => setFeatured(res.data)).catch(() => {});
  }, []);

  const openBooking = pkg => e => { e?.preventDefault(); setBooking({ open: true, pkg: pkg || null }); };
  const closeBooking = () => {
    setBooking(b => ({ ...b, open: false }));
    if (bookingOnLoad) navigate('/');
  };

  const avg = reviews.length ? reviews.reduce((sum, r) => sum + r.stars, 0) / reviews.length : 0;
  const avgLabel = avg.toFixed(1);
  const quoted = [...featured, ...reviews.filter(r => r.text?.trim())].slice(0, 6);

  return (
    <div className="sm-site">
      <div className="page" id="top">
        <header className="x-topnav">
          <a className="x-logo" href="#top" aria-label="Sauna Man home"><img className="x-logo__mark" src="/logo-mark.png" alt="Sauna Man logo" width="56" height="56" /></a>
          <nav className="x-topnav__links" aria-label="Main">
            <a href="#how">How it works</a>
            <a href="#where">Locations</a>
            <a href="#private">Private events</a>
            <a href="#community">Community</a>
            <a href="#faq">FAQ</a>
          </nav>
          <a className="x-cta" href="#book" onClick={openBooking()}>Book now</a>
        </header>

        <main className="main">
          <section className="hero">
            <img className="hero__img" src={heroImg} alt="A group in swimsuits on the grass by the Bay, the Golden Gate Bridge behind them" style={{ objectPosition: '50% 88%' }} />
            <div className="hero__copy">
              <p className="hero__eyebrow">Mobile sauna · Cold plunge · San Francisco</p>
              <h1>Here to warm the athletes and artists of the Bay.</h1>
              <p className="hero__sub">We bring a sauna tent to your chosen location: a backyard, rooftop, office or event. Sweat, plunge, repeat.</p>
              <div className="x-ctas">
                <a className="x-cta x-cta--light" href="#book" onClick={openBooking()}>{BOOK_LABEL}</a>
                <a className="x-cta x-cta--ghost" href="#how">See how it works</a>
              </div>
              <p className="hero__meta">
                {reviews.length > 0 && <><Stars count={Math.round(avg)} label={`${avgLabel} out of 5 stars`} /> {avgLabel} from guests · </>}
                1,000+ on Instagram
              </p>
            </div>
          </section>

          <section className="section x-manifesto" id="why">
            <p className="head__eyebrow">Why we do this</p>
            <p className="x-manifesto__text">Some experiences you just pass through. Others you walk away from better for having done. This is one of them. Heat that slows you down, cold that wakes you up, and good people beside you for both. You leave clearer, calmer and a little more alive than when you arrived.</p>
            <p style={{ marginTop: 20 }}><Link className="link" to="/sponsor">Like what we're about? Sponsor a community sauna &rarr;</Link></p>
          </section>

          <section className="section" id="aj">
            <div className="x-split x-split--even">
              <figure className="x-photo x-photo--square">
                <img src={ajImg} alt="AJ, smiling with a thumbs up on the beach, the Golden Gate behind him" loading="lazy" />
              </figure>
              <div className="x-letter">
                <p className="head__eyebrow">Meet AJ</p>
                <blockquote>
                  Three years ago I moved to San Francisco from Chicago with a few goals: stay a full year without chickening out, and finish my first Ironman. Somewhere along the way I fell for cold Bay swims and the people who show up for them. Sauna Man is how I bring heat, cold water and community together.
                </blockquote>
                <cite>— AJ, founder</cite>
              </div>
            </div>
          </section>

          <section className="section" id="how">
            <div className="head">
              <p className="head__eyebrow">How it works</p>
              <h2>Sweat, plunge, repeat.</h2>
              <p className="head__sub">The whole ritual, set up wherever your group is.</p>
            </div>
            <div className="steps">
              {[['01', 'Heat', 'Sweat', 'Heat up in our tent sauna.'], ['02', 'Cold', 'Plunge', 'A cold dip to reset. Always optional.'], ['03', 'Again', 'Repeat', 'Warm back up, hang out, do it again.']].map(([num, eyebrow, title, text]) => (
                <article className="step" key={num}>
                  <div className="step__intro"><p className="step__num">{num}</p><p className="step__eyebrow">{eyebrow}</p></div>
                  <div><h3>{title}</h3><p>{text}</p></div>
                </article>
              ))}
            </div>
            <div className="cards">
              <div>
                <h3>Included with every private session</h3>
                <p>Your private sauna tent, set up at your place.</p>
              </div>
            </div>
          </section>

          <section className="section" id="where">
            <div className="head">
              <p className="head__eyebrow">We come to your chosen location</p>
              <h2>Your place, our heat.</h2>
              <p className="head__sub">Anywhere around the Bay Area with a flat spot for the tent.</p>
            </div>
            <div className="cards x-spots">
                <div><h3>Backyards &amp; homes</h3><p>Birthdays, game days and weekend hangs without leaving home.</p></div>
                <div><h3>Rooftops &amp; patios</h3><p>City views, a hot tent and your whole building invited.</p></div>
                <div><h3>Offices &amp; team events</h3><p>An offsite your team will actually talk about.</p></div>
                <div><h3>Private venues &amp; parties</h3><p>Weddings, retreats and celebrations.</p></div>
            </div>
            <p className="head__sub" style={{ marginTop: 24 }}>Some places we've set up in the past: Baker Beach, Crissy Field, West Bluff Picnic Area, Aquatic Park, China Beach and Ocean Beach. Pick your spot when you book and we'll confirm it with you before your session.</p>
          </section>

          <section className="section" id="private">
            <div className="head">
              <p className="head__eyebrow">Private sessions &amp; pricing</p>
              <h2>Your own sauna party, for up to 40.</h2>
              <p className="head__sub">Bring your crew, we'll bring the heat. Stay as long as the good times roll.</p>
            </div>
            <div className="x-split">
              <figure className="x-photo x-photo--tall">
                <img src={tentImg} alt="The black tent sauna on the grass, the Golden Gate in fog behind it" />
              </figure>
              <div className="x-stack">
                <div className="cards">
                  {Object.values(PACKAGES).map(p => {
                    const twoHours = p.rate * 2;
                    return (
                      <div className="x-pkg" key={p.tents} onClick={openBooking(p.tents)}>
                        <h3>{p.name}</h3>
                        <p className="x-price">{money(twoHours)}</p>
                        <p className="fineprint">2-hour minimum · {money(p.rate)}/hr after</p>
                        <p>{p.people}</p>
                        <p className="fineprint">{p.cozy}</p>
                        <button type="button" className="x-cta x-cta--quiet" onClick={e => { e.stopPropagation(); openBooking(p.tents)(e); }}>Choose {p.name}</button>
                      </div>
                    );
                  })}
                </div>
                <div className="breakdown">
                  <dl>
                    {[2, 3, 4].map(h => (
                      <div className="row" key={h}>
                        <dt>{h} hours <small>{h === 2 ? 'Minimum · ' : ''}1 Tent / 2 Tents</small></dt>
                        <dd>{money(PACKAGES[1].rate * h)} / {money(PACKAGES[2].rate * h)}</dd>
                      </div>
                    ))}
                    <div className="row"><dt>Sat &amp; Sun</dt><dd>9 AM–8 PM</dd></div>
                    <div className="row"><dt>Weekdays</dt><dd>5–9 PM</dd></div>
                  </dl>
                </div>
                <div className="x-ctas">
                  <a className="x-cta" href="#book" onClick={openBooking()}>{BOOK_LABEL}</a>
                </div>
              </div>
            </div>
          </section>

          <section className="section" id="who">
            <div className="head">
              <p className="head__eyebrow">Sauna as a Service</p>
              <h2>For any crew that's earned a good sweat.</h2>
            </div>
            <div className="x-split">
              <figure className="x-photo">
                <img src={flyerImg} alt="Sauna as a Service flyer listing the kinds of events Sauna Man hosts" loading="lazy" />
              </figure>
              <div className="cards">
                <div>
                  <h3>Teams &amp; holiday parties</h3>
                  <p>Some bosses get their team to drink the Kool-Aid. Others book a sauna and let them sweat it out.</p>
                </div>
                <div><h3>Birthdays &amp; celebrations</h3><p>Raise a toast between rounds of heat and cold.</p></div>
                <div><h3>Run, swim &amp; cycling clubs</h3><p>The best post-workout hang in the city.</p></div>
                <div><h3>Athletic recovery</h3><p>Heat and cold water after race day.</p></div>
              </div>
            </div>
          </section>

          <section className="section" id="gallery">
            <div className="head">
              <p className="head__eyebrow">Gallery</p>
              <h2>What a session looks like.</h2>
              <p className="head__sub">Inside the tent, out on the sand, and everything in between.</p>
            </div>
            <div className="x-gallery">
              <img className="x-gallery__lead" src={gInside} alt="A smiling group packed inside the tent sauna" loading="lazy" />
              <img src={gBackyard} alt="A backyard sauna party with a guest in the cold plunge tub" loading="lazy" />
              <img src={gSunset} alt="The tent sauna on the beach at sunset" loading="lazy" />
              <img className="x-gallery__wide" src={gTwoGG} alt="Two tent saunas on the grass with the Golden Gate behind them" loading="lazy" />
              <img src={gWaves} alt="The tent sauna on the sand with waves rolling in" loading="lazy" />
              <img src={gDay} alt="The tent sauna on the grass with the Golden Gate behind it" loading="lazy" />
              <img className="x-gallery__wide" src={gCrew} alt="A big group photo by the tents with the Golden Gate behind them" loading="lazy" />
              <img src={gRinse} alt="A guest tipping his head back under a cold rinse beside the tent" loading="lazy" />
              <img src={gRobe} alt="A smiling guest in a robe stepping out of the sauna tent" loading="lazy" />
              <video className="x-gallery__wide" src={gVideo} poster={gPoster} autoPlay muted loop playsInline aria-label="Swimmers taking a sunset plunge in the ocean" />
              <img src={gEmpty} alt="Inside the tent: wooden benches, stools and the round skylight" loading="lazy" />
              <img src={gDusk} alt="The tent sauna on the grass at dusk with the Golden Gate behind it" loading="lazy" />
              <img className="x-gallery__wide" src={gSunrise} alt="Two tent saunas at sunset with a crowd on the waterfront" loading="lazy" />
              <img className="x-gallery__wide" src={gRest} alt="Guests resting on beach towels after a session, the Golden Gate in the distance" loading="lazy" />
              <img src={gSunBall} alt="The tent sauna on the beach as the sun sets" loading="lazy" />
              <img src={gSFRC} alt="The tent sauna set up outside San Francisco Running Company" loading="lazy" />
              <img src={gSquad} alt="A crew in swimsuits after a plunge, posing by the Sauna Man sign" loading="lazy" />
            </div>
          </section>


          <section className="section" id="community">
            <div className="head">
              <p className="head__eyebrow">Community</p>
              <h2>A year of Fridays with the Salty Dogs.</h2>
              <p className="head__sub">Weekly swims with Salty Dogs Club SF, sunset sauna socials with Bare Ritual Sauna, and pancakes + sauna rides with Let's Go Cycling Club.</p>
            </div>
            <div className="x-strip">
              <img src={swimCrewImg} alt="The swim crew in swimsuits and wetsuits, smiling on a beach by a pier" loading="lazy" />
              <img src={communityImg} alt="People and a dog hanging out on beach towels" loading="lazy" />
            </div>
            <p className="x-partners" aria-label="Community partners">
              <span>Salty Dogs Club SF</span><span>Bare Ritual Sauna</span><span>Let's Go Cycling Club</span><span>San Francisco Running Company</span><span>PAC Running Club</span>
            </p>
            <aside className="callout" aria-label="Upcoming events" id="events">
              <p className="callout__head">Upcoming events</p>
              {events.length === 0 ? (
                <p className="callout__lead"><strong>Next community session:</strong> dates drop on Instagram first.</p>
              ) : (
                <div className="breakdown sm-events">
                  <dl>
                    {events.map(event => (
                      <div className="row" key={event._id}>
                        <dt>{event.name}<small>{formatEventDate(event.date)} · {money(event.price)}</small></dt>
                        <dd>{event.booked ? <span className="chip">Fully booked</span> : <Link className="x-cta x-cta--quiet" to={`/book/${event._id}`}>Book</Link>}</dd>
                      </div>
                    ))}
                  </dl>
                </div>
              )}
              <div className="x-ctas">
                <a className="link" href={INSTAGRAM} target="_blank" rel="noopener noreferrer">Follow @saunamansf</a>
              </div>
            </aside>
          </section>

          {quoted.length > 0 && (
            <section className="section" id="reviews">
              <div className="head">
                {reviews.length > 0
                  ? <p className="head__eyebrow"><span className="x-stars" aria-hidden="true">{'★'.repeat(Math.round(avg))}</span> {avgLabel} from guests</p>
                  : <p className="head__eyebrow">From our guests</p>}
                <h2>What guests say after the plunge.</h2>
              </div>
              <div className="cards">
                {quoted.map(r => (
                  <div key={r._id}>
                    <Stars count={r.stars} label={`${r.stars} stars`} />
                    <p className="quote">"{r.text.trim()}"</p>
                    <p className="fineprint">{r.name}</p>
                  </div>
                ))}
              </div>
            </section>
          )}

          <section className="section" id="faq">
            <div className="head">
              <p className="head__eyebrow">FAQ</p>
              <h2>Good to know before you go.</h2>
            </div>
            <div className="x-faq">
              {FAQ.map(([q, a]) => (
                <details key={q}>
                  <summary>{q}</summary>
                  {a === 'waiver'
                    ? <p>Yes, everyone signs a quick <Link className="link" to="/waiver">online waiver</Link> before the session.</p>
                    : <p>{a}</p>}
                </details>
              ))}
            </div>
          </section>

          <section className="x-band" aria-label="Book">
            <h2>Bring the people. We'll bring the heat.</h2>
            <p>Private sessions for up to 40, from {money(MIN_PRICE)} for the 2-hour minimum.</p>
            <a className="x-cta x-cta--light" href="#book" onClick={openBooking()}>{BOOK_LABEL}</a>
            <p style={{ marginTop: 16 }}><Link to="/gift-cards" style={{ color: 'inherit' }}>Or give it as a gift card &rarr;</Link></p>
          </section>
        </main>

        <footer className="foot">
          <p><strong>Sauna Man Contrast Therapy</strong> · San Francisco · <a className="link" href="mailto:support@saunaman-sf.com">support@saunaman-sf.com</a> · <a className="link" href={INSTAGRAM} target="_blank" rel="noopener noreferrer">Instagram @saunamansf</a></p>
          <nav aria-label="Footer">
            <Link to="/waiver">Sign the waiver</Link>
            <Link to="/donate">Pay for a session</Link>
            <Link to="/gift-cards">Gift cards</Link>
            <Link to="/sponsor">Sponsor a community sauna</Link>
          </nav>
        </footer>
      </div>

      <BookingDialog open={booking.open} initialPackage={booking.pkg} onClose={closeBooking} />
    </div>
  );
}

export default Home;
