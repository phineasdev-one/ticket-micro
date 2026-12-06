import { Logger } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import {
  createProxyMiddleware,
  type RequestHandler,
} from 'http-proxy-middleware';
import type { NextFunction, Request, Response } from 'express';
import { SERVICE_PORTS } from '@app/common';

export interface DownstreamServiceConfig {
  prefix: string;
  target: string;
  name: string;
}

interface GatewayJwtPayload {
  sub?: string;
}

const protectedEventRoutes = [
  { method: 'GET', path: /^\/my-events\/?$/ },
  { method: 'POST', path: /^\/?$/ },
  { method: 'PUT', path: /^\/[^/]+\/?$/ },
  { method: 'POST', path: /^\/[^/]+\/(?:publish|cancel)\/?$/ },
];

export function getDownstreamServices(): DownstreamServiceConfig[] {
  return [
    {
      prefix: '/auth',
      target:
        process.env.AUTH_SERVICE_URL ??
        `http://localhost:${SERVICE_PORTS.AUTH_SERVICE}`,
      name: 'auth-service',
    },
    {
      prefix: '/events',
      target:
        process.env.EVENTS_SERVICE_URL ??
        `http://localhost:${SERVICE_PORTS.EVENTS_SERVICE}`,
      name: 'events-service',
    },
    {
      prefix: '/tickets',
      target:
        process.env.TICKETS_SERVICE_URL ??
        `http://localhost:${SERVICE_PORTS.TICKETS_SERVICE}`,
      name: 'tickets-service',
    },
  ];
}

function matchesPrefix(pathname: string, prefix: string): boolean {
  return pathname === prefix || pathname.startsWith(`${prefix}/`);
}

function requiresEventAuthentication(method: string, path: string): boolean {
  return protectedEventRoutes.some(
    (route) => route.method === method && route.path.test(path),
  );
}

function sendUnauthorized(response: Response): void {
  response.status(401).json({ statusCode: 401, message: 'Unauthorized' });
}

export function createGatewayProxy(
  jwtService: Pick<JwtService, 'verifyAsync'>,
  services: DownstreamServiceConfig[] = getDownstreamServices(),
) {
  const proxies = new Map<string, RequestHandler>();

  for (const service of services) {
    const logger = new Logger(`Proxy[${service.name}]`);
    const prefix = service.prefix.replace(/\/$/, '');

    proxies.set(
      prefix,
      createProxyMiddleware({
        target: service.target,
        changeOrigin: true,
        pathRewrite: (path) => {
          const rewrittenPath = path.slice(prefix.length) || '/';
          return rewrittenPath.startsWith('?')
            ? `/${rewrittenPath}`
            : rewrittenPath;
        },
        on: {
          error: (error, _request, response) => {
            logger.error(
              `Error proxying to ${service.target}: ${error.message}`,
            );

            if ('writeHead' in response && !response.headersSent) {
              response.writeHead(502, { 'Content-Type': 'application/json' });
              response.end(
                JSON.stringify({
                  statusCode: 502,
                  message: `Bad Gateway: ${service.name} unavailable`,
                  timestamp: new Date().toISOString(),
                }),
              );
            }
          },
        },
      }),
    );
  }

  return (request: Request, response: Response, next: NextFunction) => {
    const service = services.find((candidate) =>
      matchesPrefix(request.path, candidate.prefix.replace(/\/$/, '')),
    );

    if (!service) {
      next();
      return;
    }

    const prefix = service.prefix.replace(/\/$/, '');
    const path = request.path.slice(prefix.length) || '/';
    const proxy = proxies.get(prefix);

    if (!proxy) {
      next();
      return;
    }

    const isEventsService = service.name === 'events-service';
    const isTicketsService = service.name === 'tickets-service';
    if (isEventsService || isTicketsService) {
      // These headers are an internal identity contract, never trust client values.
      delete request.headers['x-user-id'];
      delete request.headers['x-user-role'];
    }

    const forward = () => {
      void proxy(request, response, next);
    };

    if (
      isTicketsService ||
      (isEventsService && requiresEventAuthentication(request.method, path))
    ) {
      const authorization = request.headers.authorization;
      const bearerToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1];

      if (!bearerToken) {
        sendUnauthorized(response);
        return;
      }

      void jwtService
        .verifyAsync<GatewayJwtPayload>(bearerToken)
        .then((payload) => {
          if (!payload.sub) {
            sendUnauthorized(response);
            return;
          }

          request.headers['x-user-id'] = payload.sub;
          // The Auth Service currently signs tokens without a role claim; match
          // the previous gateway controller's USER fallback.
          request.headers['x-user-role'] = 'USER';
          forward();
        })
        .catch(() => sendUnauthorized(response));
      return;
    }

    forward();
  };
}
