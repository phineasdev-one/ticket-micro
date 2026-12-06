import { useState } from 'react';
import type { Activity } from './api.js';

export function explainActivity(
  activity: Pick<Activity, 'method' | 'path' | 'status'>,
) {
  const { method, path, status } = activity;
  if (status < 200 || status >= 300) {
    return {
      topic: null,
      producer: null,
      note: 'The HTTP request failed. No Kafka delivery can be inferred; check the service logs before retrying.',
    };
  }
  if (method === 'POST' && path === '/auth/register') {
    return {
      topic: 'user.registered',
      producer: 'Auth Service',
      note: 'Auth saves the user, then emits this event. Notification Service consumes it and sends a welcome email.',
    };
  }
  if (method === 'POST' && path === '/tickets/purchase') {
    return {
      topic: 'ticket.purchased',
      producer: 'Ticket Service',
      note: 'Tickets are saved as CONFIRMED, then this event is emitted. Notification Service consumes it to send the ticket email. There is no payment flow here.',
    };
  }
  if (method === 'POST' && /^\/tickets\/[^/]+\/cancel$/.test(path)) {
    return {
      topic: 'ticket.cancelled',
      producer: 'Ticket Service',
      note: 'The ticket status is updated, then this event is emitted. Notification Service consumes it to send a cancellation email.',
    };
  }
  if (method === 'POST' && path === '/events') {
    return {
      topic: 'event.created',
      producer: 'Events Service',
      note: 'The draft is saved, then this event is emitted. No notification handler for this topic is implemented in this project.',
    };
  }
  return {
    topic: null,
    producer: null,
    note: 'HTTP only: this action does not emit a Kafka event in the current implementation. Login, reads, and publishing an event use HTTP without emitting a topic.',
  };
}

export function LearningPanel({ activities }: { activities: Activity[] }) {
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selected =
    activities.find((activity) => activity.id === selectedId) ??
    activities.find((activity) => activity.method !== 'GET') ??
    activities[0];
  const explanation = selected ? explainActivity(selected) : null;
  return (
    <aside className="learning-panel" aria-label="Kafka learning panel">
      <div className="eyebrow">UNDER THE HOOD</div>
      <h2>Follow the message.</h2>
      <p>Your browser speaks HTTP. Your services speak Kafka.</p>
      <ol className="flow">
        <li>
          <span>01</span>
          <div>
            <strong>You click a button</strong>
            <small>React sends HTTP to the API Gateway.</small>
          </div>
        </li>
        <li>
          <span>02</span>
          <div>
            <strong>A service saves data</strong>
            <small>Auth, Events, or Tickets writes to PostgreSQL.</small>
          </div>
        </li>
        <li>
          <span>03</span>
          <div>
            <strong>A producer emits an event</strong>
            <small>Kafka stores a message in a named topic.</small>
          </div>
        </li>
        <li>
          <span>04</span>
          <div>
            <strong>A consumer reacts later</strong>
            <small>Notifications reads supported topics and sends email.</small>
          </div>
        </li>
      </ol>
      <div className="learning-note">
        <strong>HTTP success != email delivered</strong>
        <p>
          The API response does not confirm Kafka delivery or consumer
          completion. These writes and emits are not an atomic transaction.
        </p>
      </div>
      <div className="section-heading">
        <h3>HTTP activity</h3>
        <span>Last 8 requests</span>
      </div>
      {activities.length === 0 ? (
        <p className="muted">
          Register or sign in to see your first request here.
        </p>
      ) : (
        <div className="activity-list">
          {activities.map((activity) => (
            <button
              key={activity.id}
              className={`activity ${selected?.id === activity.id ? 'selected' : ''}`}
              onClick={() => setSelectedId(activity.id)}
            >
              <span>
                <b>{activity.method}</b> {activity.path}
              </span>
              <small>
                {activity.time}{' '}
                <em
                  className={
                    activity.status >= 200 && activity.status < 300
                      ? 'ok'
                      : 'failed'
                  }
                >
                  {activity.status || 'NETWORK'}
                </em>
              </small>
            </button>
          ))}
        </div>
      )}
      {selected && explanation && (
        <div className="request-detail">
          <h3>
            {explanation.topic
              ? 'Expected Kafka side effect'
              : 'What this request does'}
          </h3>
          {explanation.topic && (
            <>
              <code className="topic">{explanation.topic}</code>
              <p>
                <strong>Producer:</strong> {explanation.producer}
              </p>
            </>
          )}
          <p>{explanation.note}</p>
          <details>
            <summary>Actual HTTP response (tokens hidden)</summary>
            <pre>{JSON.stringify(selected.response, null, 2)}</pre>
          </details>
        </div>
      )}
      <div className="inspect-links">
        <a href="http://localhost:8080" target="_blank" rel="noreferrer">
          Open Kafka UI <span aria-hidden="true">&#8599;</span>
        </a>
        <a href="http://localhost:8025" target="_blank" rel="noreferrer">
          Open MailHog inbox <span aria-hidden="true">&#8599;</span>
        </a>
      </div>
      <small className="muted">
        Requires Docker Compose. This panel explains the code's expected flow;
        it is not live broker telemetry. In Kafka UI, compare topic messages and
        the notifications-consumer-group-server offsets (Nest adds the -server
        suffix).
      </small>
    </aside>
  );
}
