import { useCallback, useEffect, useMemo, useState } from 'react';
import type { FormEvent } from 'react';
import { createApi } from './api.js';
import type { Activity, Event, Ticket, User } from './api.js';
import { LearningPanel } from './LearningPanel.js';

type Page = 'events' | 'tickets' | 'create';
type Session = { token: string; user: User };
type Notice = { kind: 'success' | 'error'; text: string };

const money = (cents: number) =>
  new Intl.NumberFormat('en-US', { style: 'currency', currency: 'USD' }).format(
    cents / 100,
  );
const dateLabel = (date: string) =>
  new Date(date).toLocaleString(undefined, {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
const message = (error: unknown) =>
  error instanceof Error
    ? error.message
    : 'Something went wrong. Check the service logs.';

function textField(data: FormData, name: string): string {
  const value = data.get(name);
  if (typeof value !== 'string') {
    throw new Error(`Missing text field: ${name}. Please reload the form.`);
  }
  return value;
}

export function App() {
  const [session, setSession] = useState<Session | null>(null);
  const [authMode, setAuthMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [page, setPage] = useState<Page>('events');
  const [events, setEvents] = useState<Event[]>([]);
  const [myEvents, setMyEvents] = useState<Event[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [activities, setActivities] = useState<Activity[]>([]);
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [cancelId, setCancelId] = useState<string | null>(null);

  const record = useCallback((activity: Activity) => {
    setActivities((previous) => [activity, ...previous].slice(0, 8));
  }, []);
  const clearSession = useCallback(() => {
    setSession(null);
    setEvents([]);
    setMyEvents([]);
    setTickets([]);
    setCancelId(null);
    setPage('events');
    setLoading(false);
  }, []);
  const unauthorized = useCallback(() => {
    clearSession();
    setNotice({
      kind: 'error',
      text: 'Your session has expired. Please sign in again.',
    });
  }, [clearSession]);
  const api = useMemo(
    () => createApi(session?.token ?? null, record, unauthorized),
    [session?.token, record, unauthorized],
  );

  useEffect(() => {
    if (!session) return;
    let active = true;
    setLoading(true);
    void Promise.all([
      api<Event[]>('/events'),
      api<Event[]>('/events/my-events'),
      api<Ticket[]>('/tickets/my-tickets'),
    ])
      .then(([available, owned, purchased]) => {
        if (!active) return;
        setEvents(available);
        setMyEvents(owned);
        setTickets(purchased);
      })
      .catch((error: unknown) => {
        if (active) setNotice({ kind: 'error', text: message(error) });
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [session, api]);

  async function refresh() {
    setLoading(true);
    try {
      const [available, owned, purchased] = await Promise.all([
        api<Event[]>('/events'),
        api<Event[]>('/events/my-events'),
        api<Ticket[]>('/tickets/my-tickets'),
      ]);
      setEvents(available);
      setMyEvents(owned);
      setTickets(purchased);
    } catch (error) {
      setNotice({
        kind: 'error',
        text: `Could not refresh data: ${message(error)}`,
      });
    } finally {
      setLoading(false);
    }
  }

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setNotice(null);
    try {
      await action();
    } catch (error) {
      setNotice({ kind: 'error', text: message(error) });
    } finally {
      setBusy(false);
    }
  }

  function authenticate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    void run(async () => {
      const credentials = {
        email: textField(data, 'email').trim(),
        password: textField(data, 'password'),
      };
      if (authMode === 'register') {
        await api<{ message: string; userId: string }>(
          '/auth/register',
          'POST',
          {
            ...credentials,
            name: textField(data, 'name').trim(),
          },
        );
        form.reset();
        setEmail(credentials.email);
        setAuthMode('login');
        setNotice({
          kind: 'success',
          text: 'Account created! Sign in next, and check MailHog for the welcome email.',
        });
      } else {
        const result = await api<{ access_token: string; users: User }>(
          '/auth/login',
          'POST',
          credentials,
        );
        setSession({ token: result.access_token, user: result.users });
        setNotice({
          kind: 'success',
          text: `Welcome, ${result.users.name}. Let's follow your first Kafka event.`,
        });
      }
    });
  }

  function createEvent(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    void run(async () => {
      await api<Event>('/events', 'POST', {
        title: textField(data, 'title').trim(),
        description: textField(data, 'description').trim(),
        location: textField(data, 'location').trim(),
        date: new Date(textField(data, 'date')).toISOString(),
        capacity: Number(textField(data, 'capacity')),
        price: Math.round(Number(textField(data, 'price')) * 100),
      });
      form.reset();
      setNotice({
        kind: 'success',
        text: 'Draft created. event.created is expected in Kafka. Publish the draft below to make tickets available.',
      });
      await refresh();
    });
  }

  function purchase(event: FormEvent<HTMLFormElement>, eventId: string) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    void run(async () => {
      const quantity = Number(textField(data, 'quantity'));
      const result = await api<{ message: string; ticket: Ticket }>(
        '/tickets/purchase',
        'POST',
        { eventId, quantity },
      );
      setPage('tickets');
      setNotice({
        kind: 'success',
        text: `Ticket ${result.ticket.ticketCode} confirmed. Check ticket.purchased in Kafka UI, then your email in MailHog.`,
      });
      await refresh();
    });
  }

  return (
    <div className="app">
      <header className="site-header">
        <a className="brand" href="/" aria-label="EventFlow home">
          <span className="brand-mark" aria-hidden="true">
            e.
          </span>
          EventFlow<span className="brand-tag">KAFKA LAB</span>
        </a>
        <div className="header-actions">
          <span className="local-tag">
            <span /> Local learning project
          </span>
          {session && (
            <button
              className="button ghost"
              disabled={busy || loading}
              onClick={() => {
                clearSession();
                setActivities([]);
                setNotice(null);
              }}
            >
              Sign out
            </button>
          )}
        </div>
      </header>
      <main className="layout">
        <section className="workspace">
          <div className="hero">
            <div className="eyebrow">SMALL APP. BIG IDEAS.</div>
            <h1>
              Get a ticket.
              <br />
              <span>Understand the journey.</span>
            </h1>
            <p>
              A hands-on playground for HTTP, Kafka, and the services in
              between. One action at a time.
            </p>
            <div className="journey">
              <span>01 Create an account</span>
              <i aria-hidden="true">&rarr;</i>
              <span>02 Get a ticket</span>
              <i aria-hidden="true">&rarr;</i>
              <span>03 Follow the event</span>
            </div>
          </div>

          {notice && (
            <div
              className={`notice ${notice.kind}`}
              role={notice.kind === 'error' ? 'alert' : 'status'}
            >
              {notice.text}
              <button
                aria-label="Dismiss message"
                onClick={() => setNotice(null)}
              >
                &times;
              </button>
            </div>
          )}

          {!session ? (
            <section className="auth-card">
              <div className="auth-intro">
                <span className="eyebrow">START HERE</span>
                <h2>
                  {authMode === 'login'
                    ? 'Welcome back.'
                    : 'Your first event starts here.'}
                </h2>
                <p>
                  {authMode === 'login'
                    ? 'Sign in to browse events and get your tickets.'
                    : 'Registering is also a Kafka exercise: Auth emits user.registered.'}
                </p>
              </div>
              <div className="tabs auth-tabs" aria-label="Account options">
                <button
                  className={authMode === 'login' ? 'active' : ''}
                  disabled={busy}
                  onClick={() => {
                    setAuthMode('login');
                    setNotice(null);
                  }}
                >
                  Sign in
                </button>
                <button
                  className={authMode === 'register' ? 'active' : ''}
                  disabled={busy}
                  onClick={() => {
                    setAuthMode('register');
                    setNotice(null);
                  }}
                >
                  Create account
                </button>
              </div>
              <form key={authMode} onSubmit={authenticate}>
                <fieldset disabled={busy}>
                  {authMode === 'register' && (
                    <label>
                      Your name
                      <input
                        name="name"
                        placeholder="Alex Nguyen"
                        autoComplete="name"
                        required
                        pattern=".*\S.*"
                      />
                    </label>
                  )}
                  <label>
                    Email address
                    <input
                      name="email"
                      type="email"
                      placeholder="you@example.com"
                      autoComplete="email"
                      defaultValue={email}
                      required
                    />
                  </label>
                  <label>
                    Password
                    <input
                      name="password"
                      type="password"
                      placeholder={
                        authMode === 'register'
                          ? 'At least 6 characters'
                          : 'Your password'
                      }
                      autoComplete={
                        authMode === 'register'
                          ? 'new-password'
                          : 'current-password'
                      }
                      minLength={authMode === 'register' ? 6 : undefined}
                      required
                    />
                  </label>
                  <button className="button primary full-width" type="submit">
                    {busy
                      ? 'Please wait...'
                      : authMode === 'login'
                        ? 'Sign in to EventFlow'
                        : 'Create my account'}
                  </button>
                </fieldset>
              </form>
              <p className="form-footnote">
                Real API calls, no demo accounts. Your login stays in memory;
                refreshing the page signs you out.
              </p>
            </section>
          ) : (
            <>
              <div className="dashboard-heading">
                <div>
                  <span className="eyebrow">YOUR PLAYGROUND</span>
                  <h2>Hello, {session.user.name}.</h2>
                </div>
                <button
                  className="button ghost"
                  disabled={loading || busy}
                  onClick={() => void refresh()}
                >
                  {loading ? 'Loading...' : 'Refresh data'}
                </button>
              </div>
              <nav
                className="tabs dashboard-tabs"
                aria-label="Ticket workspace"
              >
                <button
                  className={page === 'events' ? 'active' : ''}
                  onClick={() => setPage('events')}
                >
                  Discover events
                </button>
                <button
                  className={page === 'tickets' ? 'active' : ''}
                  onClick={() => setPage('tickets')}
                >
                  My tickets <span>{tickets.length}</span>
                </button>
                <button
                  className={page === 'create' ? 'active' : ''}
                  onClick={() => setPage('create')}
                >
                  Create an event
                </button>
              </nav>
              {loading && (
                <p role="status" className="muted">
                  Loading your events and tickets...
                </p>
              )}
              {page === 'events' && (
                <>
                  <div className="section-heading">
                    <h3>Find your next experience</h3>
                    <span>Prices in USD</span>
                  </div>
                  {!loading && events.length === 0 && (
                    <div className="empty-state">
                      <span className="empty-icon" aria-hidden="true">
                        +
                      </span>
                      <h3>A blank canvas, not a dead end.</h3>
                      <p>
                        No published events yet. Create a small event, publish
                        it, then buy a ticket to trigger Kafka.
                      </p>
                      <button
                        className="button primary"
                        onClick={() => setPage('create')}
                      >
                        Create your first event
                      </button>
                    </div>
                  )}
                  <div className="event-grid">
                    {events.map((event, index) => (
                      <article className="event-card" key={event.id}>
                        <div
                          className={`event-art art-${index % 3}`}
                          aria-hidden="true"
                        >
                          <span>
                            EVENT / {String(index + 1).padStart(2, '0')}
                          </span>
                          <div className="art-circle" />
                          <div className="art-line" />
                        </div>
                        <div className="event-body">
                          <span className="eyebrow">
                            {dateLabel(event.date)}
                          </span>
                          <h3>{event.title}</h3>
                          <p className="muted">{event.location}</p>
                          {event.description && (
                            <p className="event-description">
                              {event.description}
                            </p>
                          )}
                          <div className="event-price">
                            <strong>
                              {event.price === 0 ? 'Free' : money(event.price)}
                            </strong>
                            <small>
                              per ticket &middot; capacity {event.capacity}
                            </small>
                          </div>
                          <form
                            onSubmit={(submit) => purchase(submit, event.id)}
                          >
                            <div className="purchase-row">
                              <label>
                                Quantity
                                <select
                                  name="quantity"
                                  disabled={busy || loading}
                                >
                                  {Array.from(
                                    { length: Math.min(10, event.capacity) },
                                    (_, i) => (
                                      <option key={i + 1} value={i + 1}>
                                        {i + 1}
                                      </option>
                                    ),
                                  )}
                                </select>
                              </label>
                              <button
                                type="submit"
                                className="button primary"
                                disabled={busy || loading}
                              >
                                Get tickets
                              </button>
                            </div>
                          </form>
                        </div>
                      </article>
                    ))}
                  </div>
                  {events.length > 0 && (
                    <p className="form-footnote">
                      Capacity is the event's total size, not live availability.
                      The Ticket Service checks availability when you purchase.
                      No real payment is taken.
                    </p>
                  )}
                </>
              )}
              {page === 'tickets' && (
                <>
                  <div className="section-heading">
                    <h3>Your tickets, all in one place</h3>
                    <span>Saved in PostgreSQL</span>
                  </div>
                  {!loading && tickets.length === 0 && (
                    <div className="empty-state">
                      <h3>No tickets just yet.</h3>
                      <p>
                        Get a ticket from a published event. The purchase emits
                        ticket.purchased.
                      </p>
                      <button
                        className="button primary"
                        onClick={() => setPage('events')}
                      >
                        Discover events
                      </button>
                    </div>
                  )}
                  <div className="ticket-list">
                    {tickets.map((ticket) => (
                      <article className="ticket-card" key={ticket.id}>
                        <div className="ticket-main">
                          <div className="section-heading">
                            <span
                              className={`status status-${ticket.status.toLowerCase()}`}
                            >
                              {ticket.status.replace('_', ' ')}
                            </span>
                            <small>{dateLabel(ticket.purchasedAt)}</small>
                          </div>
                          <h3>{ticket.eventTitle}</h3>
                          {ticket.eventDate && (
                            <p>
                              {dateLabel(ticket.eventDate)} &middot;{' '}
                              {ticket.eventLocation}
                            </p>
                          )}
                          <p>
                            {ticket.quantity}{' '}
                            {ticket.quantity === 1 ? 'ticket' : 'tickets'}{' '}
                            &middot; {money(ticket.totalPrice)} total
                          </p>
                          {ticket.status === 'CONFIRMED' &&
                            (cancelId === ticket.id ? (
                              <div className="cancel-confirm">
                                <p>
                                  Cancel this ticket? This cannot be undone.
                                </p>
                                <button
                                  className="button danger"
                                  disabled={busy || loading}
                                  onClick={() =>
                                    void run(async () => {
                                      await api(
                                        `/tickets/${ticket.id}/cancel`,
                                        'POST',
                                        {},
                                      );
                                      setCancelId(null);
                                      setNotice({
                                        kind: 'success',
                                        text: 'Ticket cancelled. Check ticket.cancelled and the cancellation email.',
                                      });
                                      await refresh();
                                    })
                                  }
                                >
                                  Yes, cancel ticket
                                </button>
                                <button
                                  className="button ghost"
                                  disabled={busy}
                                  onClick={() => setCancelId(null)}
                                >
                                  Keep ticket
                                </button>
                              </div>
                            ) : (
                              <button
                                className="text-button"
                                disabled={busy || loading}
                                onClick={() => setCancelId(ticket.id)}
                              >
                                Cancel ticket
                              </button>
                            ))}
                        </div>
                        <div className="ticket-stub">
                          <span className="eyebrow">YOUR TICKET CODE</span>
                          <code>{ticket.ticketCode}</code>
                          <small>
                            {ticket.status === 'CONFIRMED'
                              ? 'Show this code at the entrance.'
                              : ticket.status === 'CANCELLED'
                                ? 'Cancelled tickets cannot be used for entry.'
                                : ticket.status === 'CHECKED_IN'
                                  ? 'This ticket has already been checked in.'
                                  : 'This ticket is awaiting confirmation.'}
                          </small>
                          {ticket.status === 'CONFIRMED' && (
                            <div className="barcode" aria-hidden="true" />
                          )}
                        </div>
                      </article>
                    ))}
                  </div>
                </>
              )}
              {page === 'create' && (
                <>
                  <section className="create-card">
                    <span className="eyebrow">BUILD YOUR OWN EXERCISE</span>
                    <h3>Create a small event</h3>
                    <p>
                      Create a draft first, then publish it below. Any signed-in
                      user can organize an event.
                    </p>
                    <form onSubmit={createEvent}>
                      <fieldset disabled={busy || loading}>
                        <label>
                          Event title
                          <input
                            name="title"
                            placeholder="Kafka & Coffee"
                            maxLength={255}
                            required
                            pattern=".*\S.*"
                          />
                        </label>
                        <label>
                          Description
                          <textarea
                            name="description"
                            placeholder="A small meetup to learn how messages travel."
                            rows={3}
                          />
                        </label>
                        <div className="form-grid">
                          <label>
                            Date and time
                            <input name="date" type="datetime-local" required />
                          </label>
                          <label>
                            Location
                            <input
                              name="location"
                              placeholder="Your favorite cafe"
                              maxLength={255}
                              required
                              pattern=".*\S.*"
                            />
                          </label>
                          <label>
                            Capacity
                            <input
                              name="capacity"
                              type="number"
                              min={1}
                              max={2147483647}
                              step={1}
                              defaultValue={20}
                              required
                            />
                          </label>
                          <label>
                            Price per ticket (USD)
                            <input
                              name="price"
                              type="number"
                              min={0}
                              max={21474836.47}
                              step="0.01"
                              defaultValue={0}
                              required
                            />
                          </label>
                        </div>
                        <button type="submit" className="button primary">
                          {busy ? 'Saving...' : 'Create draft'}
                        </button>
                      </fieldset>
                    </form>
                  </section>
                  <div className="section-heading">
                    <h3>Your events</h3>
                    <span>Draft &rarr; Published &rarr; Tickets</span>
                  </div>
                  {!loading && myEvents.length === 0 && (
                    <p className="muted">
                      Your drafts will appear here after you create an event.
                    </p>
                  )}
                  {myEvents.map((event) => (
                    <article className="draft-card" key={event.id}>
                      <div>
                        <span
                          className={`status status-${event.status.toLowerCase()}`}
                        >
                          {event.status}
                        </span>
                        <h3>{event.title}</h3>
                        <p className="muted">
                          {dateLabel(event.date)} &middot; {event.location}
                        </p>
                      </div>
                      {event.status === 'DRAFT' && (
                        <button
                          className="button primary"
                          disabled={busy || loading}
                          onClick={() =>
                            void run(async () => {
                              await api<Event>(
                                `/events/${event.id}/publish`,
                                'POST',
                                {},
                              );
                              setNotice({
                                kind: 'success',
                                text: 'Event published! Find it in Discover events. Publishing itself does not emit a Kafka event.',
                              });
                              await refresh();
                            })
                          }
                        >
                          Publish event
                        </button>
                      )}
                    </article>
                  ))}
                </>
              )}
            </>
          )}
          <section className="exercise">
            <span className="eyebrow">TRY THIS NEXT</span>
            <h3>Watch asynchronous work happen.</h3>
            <p>
              Register &rarr; find <code>user.registered</code> in Kafka UI
              &rarr; open the welcome email in MailHog. Then create and publish
              an event, buy a ticket, and repeat with{' '}
              <code>ticket.purchased</code>.
            </p>
            <p className="muted">
              Want to go deeper? Stop only the Notification Service, buy a
              ticket, then restart it. The message stays in Kafka; the consumer
              can catch up later. Run services separately for this exercise
              because start:dev stops all services if one exits.
            </p>
          </section>
        </section>
        <LearningPanel activities={activities} />
      </main>
      <footer className="site-footer">
        <span>EventFlow / a microservices learning lab</span>
        <span>HTTP for the response. Kafka for the reaction.</span>
      </footer>
    </div>
  );
}
