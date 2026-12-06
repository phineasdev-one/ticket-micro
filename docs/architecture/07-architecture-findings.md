# 07. Architecture findings and uncertainty

This is a design/implementation assessment, not an exploit test or production incident investigation. Existing code is intentionally unchanged.

## Implemented patterns

| Pattern | Evidence / qualification |
|---|---|
| Monorepo shared source libraries | [Nest projects](../../nest-cli.json), [TypeScript aliases](../../tsconfig.json) |
| HTTP edge with downstream forwarding | [Gateway bootstrap](../../apps/api-gateway/src/main.ts), [proxy](../../apps/api-gateway/src/proxy/proxy.middleware.ts) |
| Layered controllers/application services | All five application modules/controllers; no separate aggregate/repository layer |
| Shared relational persistence | [DatabaseService](../../libs/database/src/database.service.ts), [Tickets cross-domain queries](../../apps/tickets-service/src/tickets-service.service.ts) |
| Event-driven side effects | Auth/Events/Tickets emits and [three notification handlers](../../apps/notifications-service/src/notifications-service.controller.ts) |
| Payload-based notification processing | [notification service](../../apps/notifications-service/src/notifications-service.service.ts); no DB lookup |
| Local infrastructure containers | [Compose](../../docker-compose.yaml), separate host startup scripts |

## Findings

| ID | Finding / consequence | Implementation evidence |
|---|---|---|
| F01 | DB write and Kafka emit are separate, with no delivery acknowledgment/outbox. HTTP success cannot prove event delivery or downstream completion. | [Auth.register](../../apps/auth-service/src/auth-service.service.ts), [Events methods](../../apps/events-service/src/events-service.service.ts), [Tickets methods](../../apps/tickets-service/src/tickets-service.service.ts) |
| F02 | SMTP failure is swallowed after logging. A completed Kafka handler need not mean delivered email; no explicit retry/DLQ/dedup exists. | [EmailService.sendEmail](../../apps/notifications-service/src/email.service.ts), [handlers](../../apps/notifications-service/src/notifications-service.controller.ts) |
| F03 | Capacity check and insert are not transactional; CHECKED_IN tickets are excluded from sold count. Capacity can be oversold or re-open after check-in. | [purchase SUM/status filter](../../apps/tickets-service/src/tickets-service.service.ts) |
| F04 | Email uniqueness is application lookup only; no unique column constraint. Concurrent registrations can duplicate email. | [users schema](../../libs/database/src/schema/users.ts), [register](../../apps/auth-service/src/auth-service.service.ts) |
| F05 | A timestamp **function** is spread as an object by all three schemas. Shared audit columns are not declared, despite updates/interfaces referring to them. Live DB schema needs confirmation. | [helper](../../libs/database/src/schema/common-columns.ts), [users](../../libs/database/src/schema/users.ts), [events](../../libs/database/src/schema/events.ts), [tickets](../../libs/database/src/schema/tickets.ts), [IBase](../../libs/common/src/interfaces/base.interface.ts) |
| F06 | Gateway's verified identity headers are not service credentials. Events/Tickets do not validate JWT locally; direct HTTP ports exist with no documented ingress isolation/mTLS. | [proxy](../../apps/api-gateway/src/proxy/proxy.middleware.ts), [Events controller](../../apps/events-service/src/events-service.controller.ts), [Tickets controller](../../apps/tickets-service/src/tickets-service.controller.ts), startup files |
| F07 | Auth token has sub/email only; Gateway always forwards USER. Existing ADMIN permission branch cannot be reached through a role-aware Gateway claim. Role enum also contains `ORGANTZER`. | [login](../../apps/auth-service/src/auth-service.service.ts), [proxy](../../apps/api-gateway/src/proxy/proxy.middleware.ts), [role schema](../../libs/database/src/schema/users.ts) |
| F08 | Event publish/cancel lack state guards; cancelling event neither cancels tickets nor sends notifications. Public ID read does not restrict event status. | [Events service](../../apps/events-service/src/events-service.service.ts), [notification handlers](../../apps/notifications-service/src/notifications-service.controller.ts) |
| F09 | Legacy Gateway TicketsModule is inactive; its array/object expectations and AuthResponse.accessToken differ from actual service responses. | [AppModule](../../apps/api-gateway/src/app.module.ts), [legacy TicketsService](../../apps/api-gateway/src/tickets/tickets.service.ts), [response interfaces](../../libs/common/src/interfaces/response.interface.ts) |
| F10 | Nest config includes nonexistent `notificationss-service`; Users/Payments only exist as constants. Default build is not an explicit all-service build. | [Nest config](../../nest-cli.json), [ports](../../libs/common/src/constants/services.constants.ts), [scripts](../../package.json) |
| F11 | Existing draw.io diagram is stale: Tickets/Notifications are marked future and MailHog unused. The project README now identifies it as historical, links the current architecture guide, and documents downstream URL overrides; the old diagram itself remains unchanged. | [draw.io](../architecture.drawio), [README](../../README.md), [proxy config](../../apps/api-gateway/src/proxy/proxy.middleware.ts) |
| F12 | Most controller/e2e tests retain Hello World scaffolding and omit infrastructure mocks. They do not validate current business behavior. Proxy/client explanation tests are focused, not full business E2E coverage. | [Auth spec](../../apps/auth-service/src/auth-service.controller.spec.ts), [Tickets spec](../../apps/tickets-service/src/tickets-service.controller.spec.ts), [Gateway e2e](../../apps/api-gateway/test/app.e2e-spec.ts), [proxy spec](../../apps/api-gateway/src/proxy/proxy.middleware.spec.ts), [frontend specs](../../frontend/src/api.spec.ts) |
| F13 | Observe configured only on Gateway; exported ObserveInstrument is not passed into NestFactory. Local environment file has no Observe keys. Actual production telemetry is Unknown. | [AppModule](../../apps/api-gateway/src/app.module.ts), [main](../../apps/api-gateway/src/main.ts) |
| F14 | Schema migration history, topic policies, production ingress, TLS, HA, CI/CD and deployment environment are absent/unverified. | [Drizzle config](../../drizzle.config.ts), [Compose](../../docker-compose.yaml), complete repository inventory |
| F15 | Event payload interfaces are compile-time only; no runtime validation/versioning, message key, or explicit correlation ID. Notifications log full payloads including user/email/ticket data. | [emits](../../apps/tickets-service/src/tickets-service.service.ts), [handlers](../../apps/notifications-service/src/notifications-service.controller.ts) |
| F16 | Database "connected" log does not verify connectivity; health endpoint does not probe dependencies. Shared schema and foreign keys couple service changes. | [DatabaseService](../../libs/database/src/database.service.ts), [health handler](../../apps/notifications-service/src/notifications-service.controller.ts), [schema](../../libs/database/src/schema/index.ts) |

## Unknown / Not Found / Needs Confirmation

- **Unknown:** actual production host/cloud, deployed process counts, external environment overrides, live database columns, currently running versions, and telemetry delivery.
- **Not Found:** additional implemented services, payment flow, gRPC, scheduled jobs, cache use, outbox/inbox, replicas/read-model store, application retry/DLQ policy, CI/CD/IaC/cluster manifests.
- **Needs Confirmation:** historical database migrations/search path, desired trust boundary for direct service ports, expected ADMIN semantics, SMTP delivery/offset behavior under failure, broker topic retention/partition/ordering policy, and production frontend hosting.

## Validation scope

Diagrams and claims are checked against the working-tree sources, not the old draw.io diagram. This task does not run database schema changes, produce traffic, modify configuration, install dependencies, or execute business workflows in production. Visual and link validation results are recorded in the [documentation index](README.md).
