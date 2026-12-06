# EventFlow architecture: implemented current state

This is a source-derived guide to the complete working-tree implementation, including the React learning UI. It is not a proposed architecture or a claim about production deployment. The [inventory](00-repository-inventory.md) records the inspected projects, files, and baseline.

## Architecture in one minute

- **React/Vite** sends HTTP commands through **API Gateway** to **Auth**, **Events**, and **Tickets**.
- The three business services use **one shared PostgreSQL database**, through per-process pg/Drizzle connections. Tickets reads user and event data directly; it does not call Auth or Events over HTTP.
- Auth, Events, and Tickets emit **seven Kafka topics**. **Notifications** consumes only `user.registered`, `ticket.purchased`, and `ticket.cancelled`, then attempts SMTP email delivery.
- **Login and event publication do not emit Kafka events.** The UI learning panel describes expected side effects; it is not a live Kafka consumer.
- Local Compose supplies PostgreSQL, Kafka, ZooKeeper, Kafka UI, Redis, and MailHog. Nest/Vite run on the host. Redis is unused. Users and Payments are constants, not implemented services.

For learning Kafka, begin with the [system diagram](diagrams/01-system-architecture.html), then compare [purchase](diagrams/06-business-workflows/04-ticket-purchase.html) with [notification delivery](diagrams/06-business-workflows/07-notification-delivery.html): **the HTTP response and downstream email are separate outcomes**.

For a beginner-friendly Vietnamese explanation, open [Kafka là tủ sổ, không phải máy xoá thư](diagrams/09-kafka-learning.html): one large-type conceptual diagram plus visible explanations of offsets, retention, ordering, retry, duplicate email, swallowed errors, heartbeat, and limits. Its P0/offset examples are illustrative, not live telemetry; Kafka-internal roles are not additional application services.

## Documentation

| Document | What it explains |
|---|---|
| [00. Repository inventory](00-repository-inventory.md) | All applications/libraries, configurations, technology, and inspection checklist |
| [01. System overview](01-system-overview.md) | Actual runtime boundaries and inactive/absent components |
| [02. Microservices catalog](02-microservices-catalog.md) | Every implemented service, HTTP API, dependencies, and authorization |
| [03. Service communication](03-service-communication.md) | Complete HTTP/SQL/SMTP/Kafka matrix, exact event fields, and failure semantics |
| [04. Data architecture](04-data-architecture.md) | Declared schema, ownership, foreign keys, consistency, and snapshot limitations |
| [05. Deployment architecture](05-deployment-architecture.md) | Local placement, ports, images, volumes, environment settings, and missing deployment evidence |
| [06. Business workflows](06-business-workflows.md) | Registration, creation/publication, purchase, cancellation, check-in, and notifications |
| [07. Architecture findings](07-architecture-findings.md) | Sixteen evidence-linked findings and explicit uncertainty classifications |

## Diagrams

All diagrams are standalone static HTML with inline accessible SVG, the requested default editorial style, and a 1280×720 frame. Open an HTML file in a browser or VS Code's integrated browser; no application server is needed. On a phone, scroll the diagram locally, not the whole page. Each diagram includes visible qualifications and links to its supporting documentation.

| Diagram | Purpose |
|---|---|
| [01. System architecture](diagrams/01-system-architecture.html) | Browser-to-Gateway commands, SQL access, Kafka side effects, and SMTP |
| [01b. System support](diagrams/01-system-support.html) | Kafka/MailHog inspection, ZooKeeper, unused Redis, and optional Observe |
| [02. Microservices architecture](diagrams/02-microservices-architecture.html) | Five service responsibilities, shared libraries, and shared persistence |
| [03. Deployment architecture](diagrams/03-deployment-architecture.html) | Six host artifacts and the three core infrastructure containers |
| [03b. Deployment support](diagrams/03-deployment-support.html) | Tool/email/Redis containers and references to core host/broker processes |
| [04. Service integration](diagrams/04-service-integration.html) | Synchronous command forwarding, producers, actual subscribers, and unhandled topics |
| [05. Database architecture](diagrams/05-database-architecture.html) | Entity-level ownership and relationships; not an assumed database per service |
| [07. Authentication and authorization](diagrams/07-authentication-flow.html) | JWT issuance/verification, identity forwarding, role behavior, and the direct-port trust gap |
| [08. Background processing](diagrams/08-background-processing.html) | Kafka handlers, email helper, SMTP failure behavior, and absent scheduled jobs/retries |

### Individual workflow sequences

| Sequence | Important distinction |
|---|---|
| [Registration](diagrams/06-business-workflows/01-registration.html) | Duplicate-email branch, password hash/insert, `user.registered`, no automatic login |
| [Event creation](diagrams/06-business-workflows/02-event-creation.html) | DRAFT insert and `event.created`; no implemented subscriber |
| [Event publication](diagrams/06-business-workflows/03-event-publication.html) | Organizer check and status update; **no Kafka event** |
| [Ticket purchase](diagrams/06-business-workflows/04-ticket-purchase.html) | Capacity checks, confirmed insert, `ticket.purchased`; **no payment** |
| [Ticket cancellation](diagrams/06-business-workflows/05-ticket-cancellation.html) | Buyer/state checks and cancellation email side effect; **no refund** |
| [Ticket check-in](diagrams/06-business-workflows/06-ticket-check-in.html) | API-client organizer flow; **no React form or event consumer** |
| [Notification delivery](diagrams/06-business-workflows/07-notification-delivery.html) | SMTP acceptance versus caught failure; handler completion is not delivery |

The support companions keep the main diagrams within the skill's node/connection budgets. Sequences collapse Vite into the caller and group some SQL queries; their captions enumerate the underlying operations. Lifelines show invocation order, not guaranteed Kafka arrival timing. Relationships in the database view are entity-level foreign keys, not network calls.

## Known limitations and findings

Read the [full findings](07-architecture-findings.md) before treating this as production-ready:

1. Database writes and Kafka emits are not atomic; there is no outbox or application delivery acknowledgment.
2. SMTP failures are logged and swallowed; there is no explicit retry, DLQ, or deduplication design.
3. Capacity checks and insertion are not transactional, and checked-in tickets no longer count in the purchase capacity calculation.
4. All three schemas spread a timestamp **function**, not its result; common audit columns are not verified declarations.
5. Gateway always forwards `USER`, and downstream services trust identity headers without their own JWT validation.
6. Production deployment, live schema/migration history, broker topic policies, instance counts, and actual telemetry delivery are **Unknown / Not Found / Needs Confirmation**, as applicable.

The historical draw.io diagram and stale scaffold tests are not authoritative architecture evidence. No hypothetical payment service, identity provider, private network, scheduled worker, retry loop, or replicated read store has been added to these diagrams.

## Validation and scope

- All five implemented Nest applications, React frontend, and three shared libraries were inspected; source links provide traceability.
- All **16 diagrams** passed the skill's HTML/accessibility self-check and geometry validator with zero findings after route corrections.
- Integrated-browser checks loaded all diagrams, checked node text bounds with the loaded fonts, and confirmed local diagram scrolling with no page-wide overflow at a 390px viewport.
- Browser-rendered previews were inspected for layout, clipping, labels, connectors, and spacing. The packaged Python PNG preview helper lacked Playwright; the existing integrated browser was used instead, without installing dependencies.
- All **324 local documentation, diagram, and implementation links** resolved.
- Existing tracked changes and application/frontend source contents were preserved against the recorded baseline. No existing project/configuration file, database data, or business logic was changed for this task.
- This documentation-only task did not run schema pushes, application builds, live business traffic, or production tests. No commit or push was performed.

HTML/SVG works offline with fallback fonts. The approved Google Fonts stylesheet supplies Instrument Serif, Geist, and Geist Mono when online; those families loaded during browser validation. A [network-free system SVG](diagrams/01-system-architecture.svg) is exported for the project README and uses fallback fonts in image contexts. PNG/PDF exports are not included.
