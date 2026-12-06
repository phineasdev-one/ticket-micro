import { describe, expect, it } from 'vitest';
import { explainActivity } from './LearningPanel.js';

describe('Kafka learning explanations', () => {
  it.each([
    ['/auth/register', 'user.registered', 'Auth Service'],
    ['/events', 'event.created', 'Events Service'],
    ['/tickets/purchase', 'ticket.purchased', 'Ticket Service'],
    ['/tickets/ticket-id/cancel', 'ticket.cancelled', 'Ticket Service'],
  ])(
    'maps successful POST %s to the implemented producer',
    (path, topic, producer) => {
      expect(
        explainActivity({ method: 'POST', path, status: 201 }),
      ).toMatchObject({ topic, producer });
    },
  );

  it.each([
    ['POST', '/auth/login'],
    ['POST', '/events/event-id/publish'],
    ['GET', '/tickets/my-tickets'],
  ])('does not claim Kafka events for %s %s', (method, path) => {
    expect(explainActivity({ method, path, status: 200 }).topic).toBeNull();
  });

  it('does not infer Kafka delivery from a failed purchase', () => {
    expect(
      explainActivity({
        method: 'POST',
        path: '/tickets/purchase',
        status: 400,
      }),
    ).toMatchObject({
      topic: null,
      producer: null,
    });
  });
});
