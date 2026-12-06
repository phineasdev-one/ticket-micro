# 02. Microservices catalog

## API Gateway

- **Entry / port:** [main](../../apps/api-gateway/src/main.ts), `SERVICE_PORTS.API_GATEWAY = 3000`. Uses Nest HTTP with body parsing disabled to preserve the proxy stream; middleware is installed before controller routes.
- **Active module:** [AppModule](../../apps/api-gateway/src/app.module.ts) imports JwtModule and Observe; it does not import TicketsModule, PassportModule, or DatabaseModule.
- **API:** `GET /` is a static diagnostic string from [AppController/AppService](../../apps/api-gateway/src/app.controller.ts). `/auth/*`, `/events/*`, `/tickets/*` are transparent middleware proxies.
- **Authentication:** [createGatewayProxy](../../apps/api-gateway/src/proxy/proxy.middleware.ts) verifies bearer JWTs and requires a `sub` claim on protected paths. It removes client identity headers and sets verified `x-user-id` plus `x-user-role: USER`.
- **Failures:** Missing/invalid token -> JSON 401; downstream connection failure -> logged JSON 502. No explicit business-call retry, timeout, circuit breaker, rate limit, or downstream service credential.
- **Dormant path:** [TicketsController](../../apps/api-gateway/src/tickets/tickets.controller.ts), [TicketsService](../../apps/api-gateway/src/tickets/tickets.service.ts), [TicketsModule](../../apps/api-gateway/src/tickets/tickets.module.ts) form an unused Axios forwarding implementation, with incompatible response interfaces.

## Auth Service

Entry [main](../../apps/auth-service/src/main.ts); port 3001; [module](../../apps/auth-service/src/auth-service.module.ts) imports DatabaseModule, KafkaModule(`auth-service-group`), PassportModule, JwtModule.

| Gateway API | Handler / behavior |
|---|---|
| `POST /auth/register` | [register](../../apps/auth-service/src/auth-service.service.ts): lookup email, reject conflict, bcrypt hash with cost 10, insert user, emit `user.registered`; returns `{message,userId}` |
| `POST /auth/login` | [login](../../apps/auth-service/src/auth-service.service.ts): lookup + bcrypt compare; sign `{sub,email}` with 1-day expiry; return `{access_token,users:{id,email,name,role}}` |
| `GET /auth/profile` | [controller](../../apps/auth-service/src/auth-service.controller.ts): Passport JWT guard -> [strategy](../../apps/auth-service/src/jwt.strategy.ts) -> safe-field user lookup |

The register/login DTOs enforce email, string password minimum length 6, and required name for registration. [main](../../apps/auth-service/src/main.ts) installs whitelist/transform/forbid-non-whitelisted validation. Missing/invalid credentials and missing profile user -> 401; duplicate email detected by application lookup -> 409. The schema does not enforce unique email. `onModuleInit` connects ClientKafka. `simulateUserRegistration` is not exposed by a controller.

## Events Service

Entry [main](../../apps/events-service/src/main.ts); port 3003; [module](../../apps/events-service/src/events-service.module.ts) imports DatabaseModule and KafkaModule(`events-service-group`). Controllers trust internal identity headers rather than verifying JWTs locally.

| Gateway API | Authentication / handler |
|---|---|
| `GET /events` | Public; `findAll` filters `PUBLISHED` |
| `GET /events/:id` | Public UUID lookup; `findOne` does not filter status |
| `GET /events/my-events` | Gateway JWT; query by organizer |
| `POST /events` | Gateway JWT; insert draft and emit `event.created` |
| `PUT /events/:id` | Gateway JWT + organizer/ADMIN condition; emit `event.updated` |
| `POST /events/:id/publish` | Gateway JWT + organizer/ADMIN condition; set PUBLISHED, **no Kafka event** |
| `POST /events/:id/cancel` | Gateway JWT + organizer/ADMIN condition; set CANCELLED, emit `event.cancelled` |

Evidence: [controller](../../apps/events-service/src/events-service.controller.ts), [application service](../../apps/events-service/src/events-service.service.ts), [create DTO](../../libs/common/src/dto/create-event.dto.ts), [partial update DTO](../../libs/common/src/dto/update-event.dto.ts).

Unknown UUID -> 404; unauthorized owner -> 403; DTO/UUID failures -> 400. ADMIN logic exists in the service, but Gateway always forwards USER. Publish/cancel have no explicit state-transition guards. Cancelling an event does not cancel its existing tickets.

## Tickets Service

Entry [main](../../apps/tickets-service/src/main.ts); port 3004; [module](../../apps/tickets-service/src/tickets-service.module.ts) imports DatabaseModule and KafkaModule(`tickets-service-group`). Every Gateway Tickets route requires JWT; downstream controllers use `x-user-id`.

| Gateway API | Behavior / response |
|---|---|
| `POST /tickets/purchase` | Read published event, buyer email, SUM(CONFIRMED quantity); insert CONFIRMED ticket; emit `ticket.purchased`; `{message,ticket}` |
| `GET /tickets/my-tickets` | User's tickets joined to current event metadata; array |
| `GET /tickets/:id` | UUID + user-filtered lookup/join; object |
| `POST /tickets/:id/cancel` | Owner only, not CANCELLED/CHECKED_IN; update; emit `ticket.cancelled`; `{message}` |
| `POST /tickets/check-in` | Lookup code + event organizer, reject cancelled/checked-in; update; emit `ticket.checked-in`; `{message,ticket}` |
| `GET /tickets/event/:eventId` | Event organizer only; raw event-ticket rows |

Evidence: [controller](../../apps/tickets-service/src/tickets-service.controller.ts), [service methods](../../apps/tickets-service/src/tickets-service.service.ts), [purchase DTO](../../libs/common/src/dto/purchase-ticket.dto.ts), [check-in DTO](../../libs/common/src/dto/check-in-ticket.dto.ts).

Purchase quantity is integer 1-10; eventId is UUID v4. Prices are integer cents; ticket code is 6 random bytes encoded as 12 uppercase hex characters. No database transaction or lock combines capacity check and insert. CHECKED_IN quantities are not counted in sold capacity. Errors: 404 missing records, 400 unpublished/insufficient capacity/state errors, 403 owner/check-in authority errors; organizer mismatch for event-ticket listing is 400, not 403.

## Notification Service

Entry [main](../../apps/notifications-service/src/main.ts); port 3006. Starts a Kafka microservice before opening HTTP; source group `notifications-consumer-group` receives Nest's server suffix. The effective default runtime group convention is `notifications-consumer-group-server`; live deployment membership remains unverified in this assessment.

- `GET /health`: static `{status:'ok',service:'notifications-service'}`; not an SMTP/broker health probe.
- [controller handlers](../../apps/notifications-service/src/notifications-service.controller.ts): `user.registered` -> welcome; `ticket.purchased` -> confirmation; `ticket.cancelled` -> cancellation.
- [application service](../../apps/notifications-service/src/notifications-service.service.ts): builds HTML from payload, with fallback recipient/event-title values on ticket notifications.
- [EmailService](../../apps/notifications-service/src/email.service.ts): SMTP host/port from environment, defaults localhost:1025, `secure:false`, fixed sender; awaits Nodemailer but logs and **does not rethrow** failures.
- No database dependency, per-user profile call, scheduled work, inbox/deduplication, retry policy, dead-letter topic, or consumer-side runtime payload validation is implemented.

## Shared cross-cutting behavior

All business HTTP applications use Nest ValidationPipe and UUID parsing where declared. The Gateway's global pipe does not validate middleware-proxied bodies; validation happens downstream. Auth/Events/Tickets connect Kafka during module initialization, so startup depends on broker connectivity.

[DatabaseService](../../libs/database/src/database.service.ts) logs "Database connected" immediately after constructing the pool, without proving a query succeeded. It ends the pool on module destroy without awaiting the returned promise. Observe is not configured in the four downstream modules. See [findings](07-architecture-findings.md) before treating log messages or successful HTTP responses as end-to-end readiness.
