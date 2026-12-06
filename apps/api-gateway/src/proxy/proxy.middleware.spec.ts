import { JwtService } from '@nestjs/jwt';
import { ExpressAdapter } from '@nestjs/platform-express';
import { createServer, type IncomingMessage, type Server } from 'node:http';
import type { Request, Response } from 'express';
import {
  createGatewayProxy,
  type DownstreamServiceConfig,
} from './proxy.middleware.js';

interface CapturedRequest {
  method: string;
  url: string;
  headers: IncomingMessage['headers'];
  body: string;
}

function listen(server: Server): Promise<void> {
  return new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
}

function getPort(server: Server): number {
  const address = server.address();
  if (!address || typeof address === 'string') {
    throw new Error('Expected an internet socket address');
  }
  return address.port;
}

function close(server: Server): Promise<void> {
  return new Promise((resolve, reject) => {
    server.close((error) => (error ? reject(error) : resolve()));
  });
}

describe('createGatewayProxy', () => {
  let upstream: Server;
  let gateway: Server;
  let capturedRequests: CapturedRequest[];
  let jwtService: JwtService;
  let upstreamTarget: string;

  beforeEach(async () => {
    capturedRequests = [];
    jwtService = new JwtService({ secret: 'gateway-test-secret' });
    upstream = createServer((request, response) => {
      const chunks: Buffer[] = [];
      request.on('data', (chunk: Buffer) => chunks.push(chunk));
      request.on('end', () => {
        capturedRequests.push({
          method: request.method ?? '',
          url: request.url ?? '',
          headers: request.headers,
          body: Buffer.concat(chunks).toString(),
        });
        response.writeHead(201, { 'Content-Type': 'application/json' });
        response.end(JSON.stringify({ forwarded: true }));
      });
    });
    await listen(upstream);
    upstreamTarget = `http://127.0.0.1:${getPort(upstream)}`;

    const adapter = new ExpressAdapter();
    const expressApp = adapter.getInstance();
    const services: DownstreamServiceConfig[] = [
      { prefix: '/auth', target: upstreamTarget, name: 'auth-service' },
      { prefix: '/events', target: upstreamTarget, name: 'events-service' },
      { prefix: '/tickets', target: upstreamTarget, name: 'tickets-service' },
    ];
    expressApp.use(createGatewayProxy(jwtService, services));
    expressApp.use((_request: Request, response: Response) =>
      response.sendStatus(404),
    );
    gateway = expressApp.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => gateway.once('listening', resolve));
  });

  afterEach(async () => {
    await Promise.all([close(gateway), close(upstream)]);
  });

  function gatewayUrl(path: string): string {
    return `http://127.0.0.1:${getPort(gateway)}${path}`;
  }

  it('strips the service prefix and forwards method, query, and body', async () => {
    const response = await fetch(gatewayUrl('/auth/register?source=web'), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: 'person@example.com' }),
    });

    expect(response.status).toBe(201);
    expect(await response.json()).toEqual({ forwarded: true });
    expect(capturedRequests).toHaveLength(1);
    expect(capturedRequests[0]).toMatchObject({
      method: 'POST',
      url: '/register?source=web',
      body: JSON.stringify({ email: 'person@example.com' }),
    });
  });

  it('preserves the Authorization header for Auth profile requests', async () => {
    const response = await fetch(gatewayUrl('/auth/profile'), {
      headers: { Authorization: 'Bearer auth-service-token' },
    });

    expect(response.status).toBe(201);
    expect(capturedRequests[0].url).toBe('/profile');
    expect(capturedRequests[0].headers.authorization).toBe(
      'Bearer auth-service-token',
    );
  });

  it('rejects protected Events routes without a valid bearer token', async () => {
    const spoofedHeaders = {
      'x-user-id': 'attacker',
      'x-user-role': 'ADMIN',
    };
    const missingTokenResponse = await fetch(gatewayUrl('/events/my-events'), {
      headers: spoofedHeaders,
    });
    const invalidTokenResponse = await fetch(gatewayUrl('/events/my-events'), {
      headers: {
        ...spoofedHeaders,
        Authorization: 'Bearer invalid-token',
      },
    });

    expect(missingTokenResponse.status).toBe(401);
    expect(invalidTokenResponse.status).toBe(401);
    expect(await missingTokenResponse.json()).toEqual({
      statusCode: 401,
      message: 'Unauthorized',
    });
    expect(await invalidTokenResponse.json()).toEqual({
      statusCode: 401,
      message: 'Unauthorized',
    });
    expect(capturedRequests).toHaveLength(0);
  });

  it('uses verified identity headers on protected Events routes', async () => {
    const token = await jwtService.signAsync({ sub: 'trusted-user' });
    const response = await fetch(gatewayUrl('/events'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'x-user-id': 'attacker',
        'x-user-role': 'ADMIN',
      },
      body: JSON.stringify({ title: 'Event' }),
    });

    expect(response.status).toBe(201);
    expect(capturedRequests[0].url).toBe('/');
    expect(capturedRequests[0].headers['x-user-id']).toBe('trusted-user');
    expect(capturedRequests[0].headers['x-user-role']).toBe('USER');
  });

  it('keeps public Events reads open but strips spoofed identity headers', async () => {
    const response = await fetch(gatewayUrl('/events?status=published'), {
      headers: {
        'x-user-id': 'attacker',
        'x-user-role': 'ADMIN',
      },
    });

    expect(response.status).toBe(201);
    expect(capturedRequests[0].url).toBe('/?status=published');
    expect(capturedRequests[0].headers['x-user-id']).toBeUndefined();
    expect(capturedRequests[0].headers['x-user-role']).toBeUndefined();
  });

  it.each([
    ['GET', '/tickets/my-tickets'],
    ['POST', '/tickets/purchase'],
    ['POST', '/tickets/ticket-id/cancel'],
    ['POST', '/tickets/check-in'],
    ['GET', '/tickets/event/event-id'],
  ])('requires a valid token for %s %s', async (method, path) => {
    for (const authorization of [undefined, 'Bearer invalid-token']) {
      const response = await fetch(gatewayUrl(path), {
        method,
        headers: {
          ...(authorization ? { Authorization: authorization } : {}),
          'x-user-id': 'attacker',
          'x-user-role': 'ADMIN',
        },
      });
      expect(response.status).toBe(401);
    }
    expect(capturedRequests).toHaveLength(0);
  });

  it('forwards ticket purchases with verified identity and intact body', async () => {
    const token = await jwtService.signAsync({ sub: 'ticket-buyer' });
    const body = JSON.stringify({ eventId: 'event-id', quantity: 2 });
    const response = await fetch(gatewayUrl('/tickets/purchase'), {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${token}`,
        'Content-Type': 'application/json',
        'x-user-id': 'attacker',
        'x-user-role': 'ADMIN',
      },
      body,
    });

    expect(response.status).toBe(201);
    expect(capturedRequests[0]).toMatchObject({
      method: 'POST',
      url: '/purchase',
      body,
    });
    expect(capturedRequests[0].headers['x-user-id']).toBe('ticket-buyer');
    expect(capturedRequests[0].headers['x-user-role']).toBe('USER');
  });

  it('returns a JSON 502 when a downstream service is unavailable', async () => {
    const unavailable = createServer();
    await listen(unavailable);
    const unavailableTarget = `http://127.0.0.1:${getPort(unavailable)}`;
    await close(unavailable);

    const services: DownstreamServiceConfig[] = [
      { prefix: '/auth', target: unavailableTarget, name: 'auth-service' },
    ];
    const adapter = new ExpressAdapter();
    const app = adapter.getInstance();
    app.use(createGatewayProxy(jwtService, services));
    const failingGateway = app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) =>
      failingGateway.once('listening', resolve),
    );

    try {
      const response = await fetch(
        `http://127.0.0.1:${getPort(failingGateway)}/auth/login`,
        { method: 'POST' },
      );
      const body = await response.json();

      expect(response.status).toBe(502);
      expect(body).toMatchObject({
        statusCode: 502,
        message: 'Bad Gateway: auth-service unavailable',
      });
      expect(body.timestamp).toEqual(expect.any(String));
    } finally {
      await close(failingGateway);
    }
  });
});
