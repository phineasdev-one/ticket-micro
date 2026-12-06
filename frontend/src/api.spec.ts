import { afterEach, describe, expect, it, vi } from 'vitest';
import { createApi, ApiError } from './api.js';

afterEach(() => vi.unstubAllGlobals());

describe('frontend API client', () => {
  it('uses the gateway proxy and bearer token for purchases', async () => {
    const result = {
      message: 'Ticket purchased successfully',
      ticket: { ticketCode: 'ABC123' },
    };
    const fetchMock = vi
      .fn()
      .mockResolvedValue(Response.json(result, { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
    const record = vi.fn();
    const request = createApi('test-token', record, vi.fn());

    expect(
      await request('/tickets/purchase', 'POST', {
        eventId: 'event-1',
        quantity: 2,
      }),
    ).toEqual(result);
    expect(fetchMock).toHaveBeenCalledWith('/api/tickets/purchase', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: 'Bearer test-token',
      },
      body: JSON.stringify({ eventId: 'event-1', quantity: 2 }),
    });
    expect(record).toHaveBeenCalledWith(
      expect.objectContaining({ status: 201, response: result }),
    );
  });

  it('returns the login token without exposing credentials or tokens in activity', async () => {
    const result = { access_token: 'private-token', users: { name: 'Alex' } };
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json(result)));
    const record = vi.fn();
    const request = createApi(null, record, vi.fn());
    expect(
      await request('/auth/login', 'POST', {
        email: 'alex@example.com',
        password: 'private-password',
      }),
    ).toEqual(result);
    const log = JSON.stringify(record.mock.calls);
    expect(log).not.toContain('private-token');
    expect(log).not.toContain('private-password');
    expect(log).not.toContain('alex@example.com');
  });

  it('surfaces validation errors and clears authenticated sessions on 401', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        Response.json(
          {
            message: [
              'Quantity must be at least 1',
              'Event ID must be a valid UUID',
            ],
          },
          { status: 400 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json({ message: 'Unauthorized' }, { status: 401 }),
      );
    vi.stubGlobal('fetch', fetchMock);
    const unauthorized = vi.fn();
    const request = createApi('expired-token', vi.fn(), unauthorized);
    await expect(request('/tickets/purchase', 'POST', {})).rejects.toThrow(
      'Quantity must be at least 1. Event ID must be a valid UUID',
    );
    expect(unauthorized).not.toHaveBeenCalled();
    await expect(request('/tickets/my-tickets')).rejects.toMatchObject({
      status: 401,
      message: 'Unauthorized',
    });
    expect(unauthorized).toHaveBeenCalledOnce();
  });

  it('reports network and non-JSON gateway failures instead of returning empty data', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockRejectedValueOnce(new TypeError('Failed to fetch'))
        .mockResolvedValueOnce(
          new Response('upstream unavailable', { status: 502 }),
        ),
    );
    const record = vi.fn();
    const request = createApi(null, record, vi.fn());
    await expect(request('/events')).rejects.toBeInstanceOf(ApiError);
    expect(record).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 0 }),
    );
    await expect(request('/events')).rejects.toThrow('non-JSON response');
    expect(record).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 502 }),
    );
  });
});
