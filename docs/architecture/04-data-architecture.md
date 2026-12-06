# 04. Data architecture

## Database inventory and ownership

[Compose](../../docker-compose.yaml) configures one PostgreSQL 16 server and database named `ticket`, with a named persistent volume. [DatabaseService](../../libs/database/src/database.service.ts) creates a separate pg Pool per importing application process, driven by `DATABASE_URL`; [Drizzle config](../../drizzle.config.ts) uses the same environment key.

There are no .NET DbContexts, separate domain databases, configured replicas, or tenant-specific schemas. Equivalent persistence entry point: the `NodePgDatabase<typeof schema>` handle on DatabaseService. Tables use `pgTable`, not an explicitly named `pgSchema`; the deployed search path/schema is **Needs Confirmation**, not assumed from a live DB.

| Domain / table | Logical writer | Readers | Ownership enforcement |
|---|---|---|---|
| `users` | Auth | Auth; Tickets reads buyer email | Shared schema/connection setting; no per-service DB grants in source |
| `events` | Events | Events; Tickets reads metadata/organizer/capacity/status | Shared DB, cross-domain foreign key |
| `tickets` | Tickets | Tickets | Shared DB, foreign keys to users/events |
| Notifications | None | Kafka payloads only | No database import or own persistence |
| Gateway / UI | None | Downstream responses | No business DB connection |

Sources: [Auth queries](../../apps/auth-service/src/auth-service.service.ts), [Events queries](../../apps/events-service/src/events-service.service.ts), [Tickets queries](../../apps/tickets-service/src/tickets-service.service.ts), [Notifications module](../../apps/notifications-service/src/notifications-service.module.ts).

## Declared physical schema

| Table | Columns / constraints in source |
|---|---|
| [users](../../libs/database/src/schema/users.ts) | UUID `id` PK with random default; email/name/password varchar(255), required; role enum required, default USER. Email is **not unique** in this declaration. Password holds bcrypt hash, not plain text. |
| [events](../../libs/database/src/schema/events.ts) | UUID PK; required date timestamp, capacity integer, title/location varchar(255), price integer default 0, status enum default DRAFT; nullable varchar description; required organizer_id FK -> users.id |
| [tickets](../../libs/database/src/schema/tickets.ts) | UUID PK; required event_id FK -> events.id and user_id FK -> users.id; quantity integer default 1, total_price integer, status enum default PENDING; ticket_code varchar(20) UNIQUE; purchased_at timestamp default now; nullable checked_in_at |

Relationships: one user -> zero or many organized events; one user -> zero or many tickets; one event -> zero or many tickets. Every event has exactly one organizer and every ticket one buyer/event because the foreign-key columns are non-null. No explicit cascade-delete rule or secondary FK index is declared.

Enums:

- Roles: `USER`, **`ORGANTZER`** (source spelling), `ADMIN`.
- Events: `DRAFT`, `PUBLISHED`, `CANCELLED`.
- Tickets: `PENDING`, `CONFIRMED`, `CHECKED_IN`, `CANCELLED`.

### Timestamp declaration mismatch

[common-columns.ts](../../libs/database/src/schema/common-columns.ts) exports `timestamps` **as a function** returning `createdAt/updatedAt` column definitions. All three table files spread `...timestamps`, not `...timestamps()`. Function properties do not provide those column definitions. Consequently, common audit columns are **not declared by those spreads**. Services nevertheless attempt `updatedAt` updates, and [shared interfaces](../../libs/common/src/interfaces/base.interface.ts) assume both fields.

The data diagram does not falsely list these common columns as verified table fields. The actual existing database may differ; deployed column presence and migration history are **Needs Confirmation**. No schema push or DB alteration was executed for this report.

## Data classifications

| Classification | What is actually present |
|---|---|
| Source of truth | PostgreSQL business records |
| Historical value | `tickets.total_price` persists the calculated purchase total; purchased_at/checked_in_at capture lifecycle times |
| Live read projection | Ticket queries join current event title/date/location; these are not immutable purchase snapshots |
| Transient integration data | Kafka event payloads; email HTML constructed from payload |
| Cached data | UI memory contains response lists; Redis business cache integration **Not Found** |
| Replicated data / CQRS store | **Not Found** |
| Version history / audit log | **Not Found**; timestamp intent is not an audit log |
| Outbox / inbox / integration queue table | **Not Found** |

## Transaction and consistency boundaries

Application services execute separate SQL statements with no `db.transaction`, reservation lock, or explicit compare-and-set state update. Each write is a database operation, not an atomic business transaction spanning lookup/check/write and Kafka publication.

- Register: lookup duplicate email then insert; no unique constraint means a concurrent duplicate race remains.
- Purchase: read event, read user, SUM only CONFIRMED tickets, then insert. Concurrent purchases can overrun capacity; checked-in tickets cease contributing to the sum.
- Cancel/check-in: read current status/ownership, then update by ID without a guarded status predicate.
- Event cancel: updates event only; tickets are not synchronized/cancelled by a consumer.
- DB writes followed by non-awaited Kafka emits can leave committed records without corresponding observed side effects.

Evidence: [register](../../apps/auth-service/src/auth-service.service.ts), [purchase/cancel/checkIn](../../apps/tickets-service/src/tickets-service.service.ts), [event cancel](../../apps/events-service/src/events-service.service.ts).
