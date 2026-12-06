# 00. Repository inventory

## Scope and method

Discovery date: 2026-12-06. Baseline commit: `0bd3618`, plus the existing working-tree changes, including the React frontend. This is a **source-derived current-state assessment**, not a statement about an observed production deployment. The existing [project README](../../README.md) describes a learning project; the requested production-oriented framing does not override implementation evidence.

All five application entry points, modules, controllers, services, shared-library code, DTOs, schema files, project configurations, tests, frontend behavior, and infrastructure configuration were inspected. Dependency caches, Git internals, generated builds, and binaries were excluded. Environment **key names only** were inspected; no private values are reproduced.

## Projects

| Project | Classification | Entry point / evidence | Dependency boundary |
|---|---|---|---|
| API Gateway | Nest HTTP application | [main.ts](../../apps/api-gateway/src/main.ts), [AppModule](../../apps/api-gateway/src/app.module.ts) | JWT verification, HTTP proxy, optional Observe; common constants |
| Auth | Nest HTTP application + Kafka producer | [main.ts](../../apps/auth-service/src/main.ts), [module](../../apps/auth-service/src/auth-service.module.ts) | Common DTOs, DatabaseModule, KafkaModule, JWT, Passport, bcrypt |
| Events | Nest HTTP application + Kafka producer | [main.ts](../../apps/events-service/src/main.ts), [module](../../apps/events-service/src/events-service.module.ts) | Common DTOs, DatabaseModule, KafkaModule |
| Tickets | Nest HTTP application + Kafka producer | [main.ts](../../apps/tickets-service/src/main.ts), [module](../../apps/tickets-service/src/tickets-service.module.ts) | Common DTOs, DatabaseModule, KafkaModule; reads users/events directly |
| Notifications | Hybrid Nest HTTP/Kafka consumer | [main.ts](../../apps/notifications-service/src/main.ts), [module](../../apps/notifications-service/src/notifications-service.module.ts) | Kafka topic constants, Nodemailer; no DatabaseModule |
| Frontend | React SPA, separate Vite entry | [index.html](../../frontend/index.html), [main.tsx](../../frontend/src/main.tsx), [App](../../frontend/src/App.tsx) | Browser fetch through Vite proxy; no direct Kafka client |
| Common | Shared source library | [exports](../../libs/common/src/index.ts), [module](../../libs/common/src/common.module.ts) | DTOs, interfaces, ports, legacy error helper; empty CommonService |
| Database | Shared source library | [exports](../../libs/database/src/index.ts), [module](../../libs/database/src/database.module.ts) | pg Pool + Drizzle + shared schema |
| Kafka | Shared source library | [exports](../../libs/kafka/src/index.ts), [module](../../libs/kafka/src/kafka.module.ts) | Nest ClientKafka factory + constants; empty KafkaService is not the active transport |

[nest-cli.json](../../nest-cli.json) also declares `notificationss-service`, but its directory, entry point, and tsconfig are **Not Found**. It is not a sixth implemented service. `USERS_SERVICE` and `PAYMENTS_SERVICE` in [service constants](../../libs/common/src/constants/services.constants.ts) are names/ports only; no corresponding application exists.

## Technology and build inventory

- [package.json](../../package.json): ESM, NestJS 12 package ranges, TypeScript 6, React 19, Vite 8, Vitest 4, KafkaJS 2, Drizzle ORM, PostgreSQL driver, Passport/JWT, bcrypt, Nodemailer, and HTTP proxy middleware. A dependency being installed does not prove an active integration.
- [.nvmrc](../../.nvmrc): Node `22.22.3`; [pnpm-lock.yaml](../../pnpm-lock.yaml) records resolved versions. [pnpm-workspace.yaml](../../pnpm-workspace.yaml) only permits build scripts for bcrypt/esbuild; there are no separate service package manifests.
- [tsconfig.json](../../tsconfig.json): strict ES2023, bundler resolution, decorator metadata, aliases `@app/common`, `@app/database`, `@app/kafka`, and five application references.
- Each [application](../../apps/) and [library](../../libs/) has its own tsconfig inheriting the root. [frontend/tsconfig.json](../../frontend/tsconfig.json) is independent and uses the React JSX transform.
- [nest-cli.json](../../nest-cli.json): monorepo, Rspack builder, default Gateway project, output cleanup. [tsconfig.build.json](../../tsconfig.build.json) still targets root `src`, which is Not Found; do not treat it as the actual application inventory.
- [package scripts](../../package.json): `start:dev` launches five watch processes with `concurrently --kill-others`; frontend uses a separate command. `build` selects Nest's default project, not an explicit all-services build. `deploy` names a CLI command but supplies no deployment topology.
- [Vitest unit config](../../vitest.config.ts) includes `**/*.spec.ts`; [e2e config](../../vitest.config.e2e.ts) includes `**/*.e2e-spec.ts`. [lint config](../../.oxlintrc.json), [formatter](../../.prettierrc), [.gitattributes](../../.gitattributes), and [.gitignore](../../.gitignore) are development controls, not runtime components.

## Infrastructure and supporting material

- [docker-compose.yaml](../../docker-compose.yaml): six infrastructure services: ZooKeeper, Kafka, Kafka UI, PostgreSQL, Redis, MailHog; named volumes. No application containers.
- [drizzle.config.ts](../../drizzle.config.ts): PostgreSQL dialect, source schema directory, migration output path. Migration files in that output directory are **Not Found**.
- [existing draw.io diagram](../architecture.drawio): inspected as documentation, not adopted as current truth. It still labels Tickets/Notifications as future work.
- [Postman collection](../EventFlow.postman_collection.json): request inventory inspected, including positive and negative Auth/Events/Tickets cases; it is not an executed test report.
- [AGENTS.md](../../AGENTS.md): development guidance. Its root `src/main.ts` description and telemetry assertions are not a replacement for the actual monorepo startup.
- [.agents/](../../.agents/) and [skills-lock.json](../../skills-lock.json): vendored diagram-authoring tooling, not application services or infrastructure. Third-party skill assets were excluded from application-source discovery; the installed skill and the relevant design references were read for generation.
- Dockerfiles, Kubernetes manifests, Helm charts, Terraform/IaC, GitHub Actions/other CI pipeline definitions, cloud deployment manifests, and load-balancer configuration: **Not Found** in the inspected source inventory.

## Inspection checklist

Each checked row covers the listed files, not just a representative service.

| Inspected | File set |
|---|---|
| [x] Gateway | `src/main.ts`, `app.module.ts`, `app.controller.ts`, `app.service.ts`, `proxy/proxy.middleware.ts`, all three `tickets/*` files, both unit specs, `test/app.e2e-spec.ts`, `tsconfig.app.json` |
| [x] Auth | `src/main.ts`, controller/module/service, `jwt.strategy.ts`, controller spec, e2e spec, application tsconfig |
| [x] Events | `src/main.ts`, controller/module/service, controller spec, e2e spec, application tsconfig |
| [x] Tickets | `src/main.ts`, controller/module/service, controller spec, e2e spec, application tsconfig |
| [x] Notifications | `src/main.ts`, controller/module/service, `email.service.ts`, controller spec, e2e spec, application tsconfig |
| [x] Common | Module/service/spec; all six DTOs and DTO index; three interfaces and index; constants and index; error/sleep utilities and index; root index; library tsconfig |
| [x] Database | Module/service/spec; users/events/tickets/common-columns/schema index; root index; library tsconfig |
| [x] Kafka | Module/service/spec; topic constants; root index; library tsconfig |
| [x] Frontend | HTML entry, Vite config, tsconfig, main, complete App/API/LearningPanel logic, both specs, stylesheet tokens and responsive rules |
| [x] Root configuration | Package manifest/lockfile/workspace, Nest config, all three root tsconfigs, both Vitest configs, Compose, Drizzle config, Node version, ignore/lint/format/Git attributes |
| [x] Existing documentation | README, AGENTS, draw.io content, Postman request inventory, skill lock metadata |
| [x] Environment | Key names only: `DATABASE_URL`, `JWT_SECRET` present in the local file; other settings fall back unless supplied externally |

No business logic, application configuration, dependency installation, database data, or existing project file was changed for this assessment.
