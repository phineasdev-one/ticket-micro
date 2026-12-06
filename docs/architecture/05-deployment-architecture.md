# 05. Deployment architecture

## Verified topology: local host applications + Compose infrastructure

The [startup scripts](../../package.json) run five Nest applications on the host. [Vite](../../frontend/vite.config.ts) runs separately at 127.0.0.1:5173. Docker Compose starts infrastructure only. Running instance counts, cloud regions, staging/production environments, and production ingress are **Unknown**.

Nest application listeners use fixed [service port constants](../../libs/common/src/constants/services.constants.ts): Gateway 3000, Auth 3001, Events 3003, Tickets 3004, Notifications 3006. Ports 3002/3005 are constants for absent services, not deployed endpoints.

## Container/network inventory

All values below are **configured**, not claims about live container health.

| Compose service | Image | Host -> container / network endpoints | Persistence |
|---|---|---|---|
| zookeeper | `confluentinc/cp-zookeeper:7.5.0` | 2181 -> 2181 | data + log volumes |
| kafka | `confluentinc/cp-kafka:7.5.0` | 9093 -> 9092; 29092 -> 29092 | kafka-data |
| kafka-ui | `provectuslabs/kafka-ui:latest` | 8080 -> 8080; cluster points to kafka:29092 / zookeeper:2181 | No volume declared |
| postgres | `postgres:16-alpine` | 5432 -> 5432 | postgres-data |
| redis | `redis:7-alpine` | 6379 -> 6379 | redis-data; unused by application |
| mailhog | `mailhog/mailhog:latest` | SMTP 1025 -> 1025; browser 8025 -> 8025 | No volume declared |

Evidence: [docker-compose.yaml](../../docker-compose.yaml). It uses the Compose default network, without explicit custom subnets/network policy, TLS termination, service healthchecks, resource limits, or application replicas.

Kafka advertises `localhost:9093` for host clients and `kafka:29092` inside Compose. The listener names map to PLAINTEXT. Kafka uses ZooKeeper and replication/min-ISR settings of 1 for internal topics. These are not evidence of a multi-broker cluster or high availability.

## Environment/configuration contract

| Key | Consumer / default |
|---|---|
| `DATABASE_URL` | DatabaseService and Drizzle CLI; no explicit source default |
| `JWT_SECRET` | Auth signer/strategy and Gateway verifier; fallback literal in source |
| `KAFKA_BROKER` | Shared constants; localhost:9093 |
| `KAFKA_CLIENT_ID` | Shared constants; ticket-micro-client |
| `AUTH_SERVICE_URL`, `EVENTS_SERVICE_URL`, `TICKETS_SERVICE_URL` | Gateway; default localhost service ports |
| `API_GATEWAY_URL` | Vite; default localhost:3000 |
| `SMTP_HOST`, `SMTP_PORT` | Notifications; localhost / 1025 |
| `OBSERVE_APP_KEY`, `OBSERVE_APP_SECRET` | Gateway optional telemetry config; placeholders by default |

Sources: [DatabaseService](../../libs/database/src/database.service.ts), [Auth module](../../apps/auth-service/src/auth-service.module.ts), [JWT strategy](../../apps/auth-service/src/jwt.strategy.ts), [proxy](../../apps/api-gateway/src/proxy/proxy.middleware.ts), [Kafka constants](../../libs/kafka/src/constants/kafka.constants.ts), [Vite](../../frontend/vite.config.ts), [EmailService](../../apps/notifications-service/src/email.service.ts), [Observe module setup](../../apps/api-gateway/src/app.module.ts).

The inspected local environment file contains DATABASE_URL/JWT_SECRET key names. External environment overrides were not inspected; secret values are deliberately omitted.

## Build, deployment, and operational limits

- Nest's default build target is Gateway. Individual services have their own configured build outputs. There is no all-project build script or checked-in CI pipeline. [Nest config](../../nest-cli.json), [package scripts](../../package.json).
- Frontend build emits `dist/frontend`; Nest output cleanup may remove that directory if backend builds run afterward. The frontend is not served by Gateway. Production static hosting and `/api` forwarding are **Needs Confirmation**.
- `start:dev` stops all subprocesses when one exits. Independent-service failure/replay exercises need separately started applications.
- `drizzle.config.ts` declares a migration output directory, but migration artifacts are absent. README describes `drizzle-kit push`; no versioned migration deployment is demonstrated.
- Dockerfiles, Kubernetes, Helm, IaC, CI/CD definitions, load balancers, service mesh, cloud storage, production SMTP provider, and production TLS/mTLS policy: **Not Found**.
- The root `deploy` script is not sufficient evidence of any hosting platform.

The deployment diagrams split core placement and support containers to remain within the skill's six-infrastructure-node/nine-artifact budget.
