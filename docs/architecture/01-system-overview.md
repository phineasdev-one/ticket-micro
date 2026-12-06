# 01. System overview

## Current architectural shape

EventFlow is a source-level Nest monorepo containing five independently bootstrapped applications and one React SPA. The main runtime pattern is **synchronous HTTP commands and reads, followed by asynchronous notification side effects**. It is not a Kafka request/reply business workflow, database-per-service system, payment saga, or demonstrated production deployment.

The [frontend API client](../../frontend/src/api.ts) sends `/api/*` requests. [Vite](../../frontend/vite.config.ts) removes `/api` and forwards them to the Gateway. The [Gateway proxy](../../apps/api-gateway/src/proxy/proxy.middleware.ts) strips `/auth`, `/events`, or `/tickets` and forwards the original HTTP method, query, body, and response to the selected service.

Auth, Events, and Tickets each instantiate the shared [DatabaseModule](../../libs/database/src/database.module.ts) in their own process. [DatabaseService](../../libs/database/src/database.service.ts) constructs a pg Pool and a Drizzle handle from `DATABASE_URL`. Sharing a library marked `@Global()` does **not** share an in-memory singleton across processes; the shared boundary is the database and schema.

[Auth](../../apps/auth-service/src/auth-service.service.ts), [Events](../../apps/events-service/src/events-service.service.ts), and [Tickets](../../apps/tickets-service/src/tickets-service.service.ts) invoke `ClientKafka.emit()` after successful writes. [Notifications](../../apps/notifications-service/src/notifications-service.controller.ts) consumes three topics and renders email from the message payload. It does not query PostgreSQL or call another business service.

## Boundaries and source of truth

| Boundary | Verified implementation |
|---|---|
| UI / browser | Memory-only JWT and HTTP activity; no persistent authentication storage or live broker telemetry in [App](../../frontend/src/App.tsx) |
| HTTP edge | Gateway verification for selected Events routes and every Tickets route; Auth profile validation remains in Auth |
| Business services | Controller -> application service -> direct Drizzle operations; no separate repository/domain-aggregate layer |
| Persistence | One configured PostgreSQL database; users/events/tickets are authoritative relational data, not replicated per-service stores |
| Async messaging | Kafka messages carry facts for side effects; no application outbox or inbox |
| Email | Nodemailer to configurable SMTP, defaulting to local MailHog; [sendEmail](../../apps/notifications-service/src/email.service.ts) logs but swallows send failures |
| Inspection tools | Kafka UI and MailHog browser links; Redis is provisioned but unused |
| Telemetry | Observe is configured only in [Gateway AppModule](../../apps/api-gateway/src/app.module.ts); actual telemetry delivery is Unknown |

## Domain responsibility

Auth writes users and issues credentials; Events writes event metadata and status; Tickets writes ticket quantity, total, code, status, and check-in time. Tickets also reads users and events, including a live join for ticket display. These are **logical responsibilities**, not independently enforced database ownership.

The purchase flow performs database availability checks and creates an immediately `CONFIRMED` ticket. There is no payment provider, payment application, payment reservation, compensating transaction, or payment-event consumer. Source: [TicketsServiceService.purchase](../../apps/tickets-service/src/tickets-service.service.ts).

## Not part of the current runtime

- The [legacy Gateway TicketsModule](../../apps/api-gateway/src/tickets/tickets.module.ts) and Axios forwarding service are not imported by the active AppModule.
- Empty CommonService/KafkaService classes are scaffolding, not background workers.
- Users/Payments service constants and payment/reset/send-email topic constants are not implemented components.
- [sendEventCancelledEmail](../../apps/notifications-service/src/notifications-service.service.ts) only logs; no `event.cancelled` consumer invokes it.
- No gRPC, WebSocket/SSE updates, distributed cache use, scheduled jobs, object storage, or external business APIs were found in application startup or service code.

See [communication](03-service-communication.md), [data](04-data-architecture.md), and [findings](07-architecture-findings.md) for the evidence and limits that the diagrams intentionally preserve.
