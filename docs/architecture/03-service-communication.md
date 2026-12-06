# 03. Service communication

## Synchronous communication matrix

| Source -> target | Mechanism / trigger / exchanged data | Failure handling / evidence |
|---|---|---|
| Browser -> Vite -> Gateway | HTTP fetch `/api/*`; JSON forms and bearer header; Vite removes `/api` | UI displays network/non-JSON/HTTP errors, clears authenticated session on 401; [api.ts](../../frontend/src/api.ts), [Vite config](../../frontend/vite.config.ts) |
| Gateway -> Auth | HTTP `/auth/*` stripped; register/login body or profile bearer token | Auth validates profile; proxy logs and returns 502 if connection fails; [proxy](../../apps/api-gateway/src/proxy/proxy.middleware.ts), [Auth controller](../../apps/auth-service/src/auth-service.controller.ts) |
| Gateway -> Events | HTTP `/events/*` stripped; event DTO / ID / query; verified user headers on protected paths | Gateway 401, service DTO/UUID 400, owner 403, missing 404; no custom HTTP retry/timeout; [proxy](../../apps/api-gateway/src/proxy/proxy.middleware.ts), [Events service](../../apps/events-service/src/events-service.service.ts) |
| Gateway -> Tickets | HTTP `/tickets/*` stripped; purchase/check-in DTOs, IDs, verified user header | All paths require Gateway JWT; downstream business errors forwarded; [proxy](../../apps/api-gateway/src/proxy/proxy.middleware.ts), [Tickets service](../../apps/tickets-service/src/tickets-service.service.ts) |
| Auth -> PostgreSQL | pg/Drizzle SQL: user lookup, insert, profile | Direct shared schema, normal driver/Nest errors; [Auth service](../../apps/auth-service/src/auth-service.service.ts) |
| Events -> PostgreSQL | SQL: event insert/select/update | No explicit transaction/retry; [Events service](../../apps/events-service/src/events-service.service.ts) |
| Tickets -> PostgreSQL | SQL: tickets writes; users/events reads and ticket-event joins | Multiple sequential reads/checks then write; no explicit locking; [Tickets service](../../apps/tickets-service/src/tickets-service.service.ts) |
| Notifications -> SMTP | SMTP send with recipient, subject, HTML | Send failure logged and swallowed; [EmailService](../../apps/notifications-service/src/email.service.ts) |
| Kafka UI -> Kafka/ZooKeeper | Cluster inspection configured in Compose | Infrastructure-only integration; [Compose](../../docker-compose.yaml) |
| Kafka -> ZooKeeper | Broker coordination endpoint `zookeeper:2181` | Compose/image configuration, not application orchestration; [Compose](../../docker-compose.yaml) |
| Browser -> Kafka UI / MailHog UI | New-tab HTTP links, not application API polling | [LearningPanel](../../frontend/src/LearningPanel.tsx); container browser ports in Compose |
| Gateway -> Observe | Optional external telemetry SDK configuration | Keys required; instrumentation is exported but not passed into bootstrap; delivery Unknown; [AppModule](../../apps/api-gateway/src/app.module.ts), [main](../../apps/api-gateway/src/main.ts) |

No Auth -> Events HTTP, Tickets -> Auth HTTP, Tickets -> Events HTTP, or Notifications -> business-service HTTP relationship exists in the active code. Tickets obtains user/event information through shared SQL instead.

## Asynchronous event matrix

Runtime producers use [KafkaModule.register](../../libs/kafka/src/kafka.module.ts). Business emits are not awaited for delivery, have no message key/transaction/outbox, and do not expose producer acknowledgment in the HTTP response.

| Topic | Producer / trigger | Payload fields emitted | Implemented subscriber |
|---|---|---|---|
| `user.registered` | [Auth.register](../../apps/auth-service/src/auth-service.service.ts), after insert | `email,userId,name,timestamp` (numeric epoch) | [Notifications.handleUserRegistered](../../apps/notifications-service/src/notifications-service.controller.ts) -> welcome email |
| `event.created` | [Events.create](../../apps/events-service/src/events-service.service.ts), draft insert | `eventId,organizerId,title,timestamp` (ISO string) | **Not Found** |
| `event.updated` | [Events.update](../../apps/events-service/src/events-service.service.ts), update | `eventId,changes,timestamp`; `changes` is field names, not changed values | **Not Found** |
| `event.cancelled` | [Events.cancel](../../apps/events-service/src/events-service.service.ts), status update | `eventId,organizerId,timestamp` | **Not Found**; no automatic ticket cancellation |
| `ticket.purchased` | [Tickets.purchase](../../apps/tickets-service/src/tickets-service.service.ts), confirmed insert | `ticketId,eventId,userId,email,eventTitle,quantity,totalPrice,ticketCode,timestamp` | [Notifications.handleTicketPurchased](../../apps/notifications-service/src/notifications-service.controller.ts) -> confirmation email |
| `ticket.cancelled` | [Tickets.cancel](../../apps/tickets-service/src/tickets-service.service.ts), status update | `ticketId,eventId,userId,email,timestamp` | [Notifications.handleTicketCancelled](../../apps/notifications-service/src/notifications-service.controller.ts) -> cancellation email |
| `ticket.checked-in` | [Tickets.checkIn](../../apps/tickets-service/src/tickets-service.service.ts), check-in update | `ticketId,eventId,ticketCode,timestamp` | **Not Found** |

The unexposed `simulateUserRegistration` helper emits only email/timestamp, unlike the real registration contract. No controller route calls it. Source: [Auth service](../../apps/auth-service/src/auth-service.service.ts).

## Declared-only topics and groups

[kafka.constants.ts](../../libs/kafka/src/constants/kafka.constants.ts) also declares `user.login`, `user.password-reset.requested`, `payment.completed`, `payment.failed`, `payment.refunded`, `notification.send-email`, `notification.send-push`. Their business producers/subscribers are **Not Found**. Login and publish-event explicitly have no emits.

Configured producer-client groups: `auth-service-group`, `events-service-group`, `tickets-service-group`. Nest Kafka clients use their own client postfix convention; connection to a group does not mean these services implement business-topic consumers. The only application `@EventPattern` declarations are the three Notifications handlers. [Notifications startup](../../apps/notifications-service/src/main.ts) sets the consumer group and starts the hybrid Kafka server.

## Reliability and semantics

- Kafka retains messages according to broker configuration; the repository does not set application-topic retention/partition/replication policies or provision topics explicitly.
- No code-defined business retry, retry topic, dead-letter queue, event version, deduplication key, outbox/inbox, or correlation ID. Library transport defaults are not an application retry design.
- No application-level guarantee of exactly-once email delivery, message ordering per user/event, atomic DB+Kafka writes, or cross-service compensation.
- SMTP failures resolve successfully at EmailService level. The handler can therefore complete without a delivered email. Do not draw a guaranteed retry arrow.
- Consumers do not build replicated read models. Notification payloads are transient inputs; PostgreSQL remains the business source of truth.
- No cache, gRPC, cron, webhook, or background synchronization mechanism was found in the inspected modules/services.
