# Ticket Micro — dự án học NestJS và Kafka

> Đây là dự án thực hành kiến trúc microservices cho một hệ thống quản lý sự kiện và vé. Mục tiêu chính hiện tại là hiểu cách các service giao tiếp đồng bộ qua HTTP và bất đồng bộ qua Kafka, không phải xây dựng một hệ thống production hoàn chỉnh.

## Mục lục

- [1. Mục tiêu và trạng thái hiện tại](#1-mục-tiêu-và-trạng-thái-hiện-tại)
- [2. Kiến trúc](#2-kiến-trúc)
  - [Tài liệu và sơ đồ](#tài-liệu-và-sơ-đồ)
- [3. Vì sao hiện tại chỉ dùng một database?](#3-vì-sao-hiện-tại-chỉ-dùng-một-database)
- [4. Công nghệ](#4-công-nghệ)
- [5. Yêu cầu trước khi chạy](#5-yêu-cầu-trước-khi-chạy)
- [6. Cài đặt lần đầu](#6-cài-đặt-lần-đầu)
- [7. Cấu hình .env](#7-cấu-hình-env)
- [8. Chạy hạ tầng bằng Docker Compose](#8-chạy-hạ-tầng-bằng-docker-compose)
- [9. Đồng bộ schema database](#9-đồng-bộ-schema-database)
- [10. Chạy các ứng dụng NestJS](#10-chạy-các-ứng-dụng-nestjs)
  - [Frontend React để học Kafka](#frontend-react-để-học-kafka)
- [11. API hiện có](#11-api-hiện-có)
- [12. Kafka trong dự án](#12-kafka-trong-dự-án)
- [13. Kiểm tra và test](#13-kiểm-tra-và-test)
- [14. Khắc phục lỗi thường gặp](#14-khắc-phục-lỗi-thường-gặp)
- [15. Hướng phát triển sau này](#15-hướng-phát-triển-sau-này)

## 1. Mục tiêu và trạng thái hiện tại

Dự án hiện có năm ứng dụng NestJS:

| Ứng dụng | Port | Vai trò |
|---|---:|---|
| API Gateway | 3000 | Điểm HTTP đầu vào; chuyển tiếp yêu cầu tới Auth, Events hoặc Ticket Service. |
| Auth Service | 3001 | Đăng ký, đăng nhập, xác thực JWT và trả thông tin hồ sơ. |
| Events Service | 3003 | Tạo, đọc, cập nhật, xuất bản và hủy sự kiện. Gửi một số event lên Kafka. |
| Ticket Service | 3004 | Mua, xem, hủy và check-in vé; gọi qua Gateway tại `/tickets`. |
| Notification Service | 3006 | Consumer Kafka gửi email đăng ký, mua và hủy vé qua MailHog. |
| Frontend React | 5173 | Đăng ký, đăng nhập, tạo/xuất bản sự kiện, mua/hủy vé và giải thích luồng Kafka. |

Cơ sở dữ liệu là PostgreSQL, dùng chung bởi Auth, Events và Ticket Service. Kafka và các công cụ phụ trợ chạy bằng Docker Compose; các ứng dụng NestJS được chạy riêng trên máy host trong hướng dẫn này.

**Đã có:** các HTTP endpoint của Gateway/Auth/Events/Tickets; schema PostgreSQL cho `users`, `events`, `tickets`; producer phát event khi đăng ký, tạo/cập nhật/hủy sự kiện và mua/hủy/check-in vé. Notification Service có handler cho `user.registered`, `ticket.purchased`, `ticket.cancelled` để gửi email.

**Giới hạn:** nhiều topic đã khai báo chưa có consumer, chưa có thanh toán thật, và thao tác ghi DB/phát Kafka chưa được bảo đảm atomic bằng transactional outbox. UI giải thích side effect dự kiến từ code, không phải dashboard xác nhận delivery Kafka.

## 2. Kiến trúc

Tài liệu kiến trúc hiện tại được đối chiếu với source trong [docs/architecture/README.md](docs/architecture/README.md), gồm bản kiểm kê toàn bộ project, 8 tài liệu phân tích và 16 sơ đồ HTML/SVG. Đây là mô tả implementation hiện có, không phải kiến trúc production đã được triển khai.

![Sơ đồ kiến trúc hệ thống: React qua Gateway tới Auth, Events, Tickets; PostgreSQL dùng chung và Kafka gửi side effect tới Notifications/MailHog](docs/architecture/diagrams/01-system-architecture.svg)

[Mở bản HTML chi tiết](docs/architecture/diagrams/01-system-architecture.html).

Luồng HTTP hiện tại:

1. Frontend React gọi `/api/*`; Vite bỏ `/api` rồi chuyển tới API Gateway tại `http://localhost:3000`. API client như curl/Postman có thể gọi Gateway trực tiếp.
2. Gateway chuyển tiếp yêu cầu xác thực tới Auth Service (`localhost:3001`), sự kiện tới Events Service (`localhost:3003`), hoặc vé tới Ticket Service (`localhost:3004`).
3. Auth, Events và Ticket Service dùng chung PostgreSQL qua thư viện `libs/database` và Drizzle ORM. Ticket Service đọc dữ liệu user/event trực tiếp từ database, không gọi HTTP sang Auth/Events.

Luồng bất đồng bộ: sau thao tác ghi DB, Auth/Events/Tickets phát tổng cộng 7 topic Kafka. Notification Service chỉ xử lý `user.registered`, `ticket.purchased`, `ticket.cancelled` để gửi email qua SMTP/MailHog. Login và publish sự kiện không phát event. HTTP thành công không bảo đảm Kafka delivery hoặc email đã gửi thành công.

Các URL downstream mặc định là `localhost`, nhưng có thể đổi bằng `AUTH_SERVICE_URL`, `EVENTS_SERVICE_URL`, `TICKETS_SERVICE_URL`; Vite dùng `API_GATEWAY_URL`. Hướng dẫn hiện tại chạy Nest/Vite trên host và hạ tầng trong Compose, chưa có cấu hình container hóa ứng dụng hoặc triển khai production.

### Tài liệu và sơ đồ

| Muốn tìm hiểu | Tài liệu |
|---|---|
| Toàn bộ kiến trúc và danh mục sơ đồ | [Architecture guide](docs/architecture/README.md) |
| Tổng quan HTTP, database, Kafka và email | [System architecture](docs/architecture/diagrams/01-system-architecture.html) |
| API và trách nhiệm của từng service | [Microservices catalog](docs/architecture/02-microservices-catalog.md) |
| Producer, topic, payload và consumer thực tế | [Communication matrix](docs/architecture/03-service-communication.md), [integration diagram](docs/architecture/diagrams/04-service-integration.html) |
| Một lần mua vé và email xảy ra như thế nào | [Purchase sequence](docs/architecture/diagrams/06-business-workflows/04-ticket-purchase.html), [notification sequence](docs/architecture/diagrams/06-business-workflows/07-notification-delivery.html) |
| Database dùng chung và quan hệ dữ liệu | [Data architecture](docs/architecture/04-data-architecture.md), [database diagram](docs/architecture/diagrams/05-database-architecture.html) |
| Host, container, port và cấu hình local | [Deployment architecture](docs/architecture/05-deployment-architecture.md) |
| Giới hạn và các vấn đề đã phát hiện | [Architecture findings](docs/architecture/07-architecture-findings.md) |

Mở các file HTML bằng trình duyệt hoặc integrated browser của VS Code; không cần chạy backend. Các sơ đồ có link tới tài liệu giải thích và source liên quan. Để học Kafka, nên đọc **purchase sequence** rồi **notification sequence** để phân biệt phản hồi HTTP với side effect bất đồng bộ.

[Sơ đồ draw.io cũ](docs/architecture.drawio) vẫn có thể mở để tham khảo/chỉnh sửa, nhưng chưa phản ánh implementation hiện tại: Tickets/Notifications còn được ghi là tương lai và MailHog là chưa dùng. Không dùng sơ đồ này làm nguồn xác nhận kiến trúc hiện có.

## 3. Vì sao hiện tại chỉ dùng một database?

Đây là lựa chọn có chủ đích để **giảm số lượng khái niệm cần học cùng lúc**. Mục tiêu trước mắt là thực hành Kafka: producer phát message, topic, consumer group, consumer xử lý bất đồng bộ và cách các service phối hợp. Nếu cùng lúc tạo một PostgreSQL riêng cho từng service, phải cấu hình nhiều database, nhiều connection string, migration riêng, khởi tạo và sao lưu từng DB, cũng như xử lý các khác biệt khi chạy local/Docker.

Với một database, bạn vẫn thực hành được:

- Tách mã nguồn và trách nhiệm thành các NestJS service.
- Dùng HTTP qua Gateway cho các thao tác cần phản hồi ngay.
- Phát event qua Kafka để học giao tiếp bất đồng bộ.
- Quản lý schema bằng Drizzle Kit.

Đổi lại, đây **không phải ranh giới dữ liệu độc lập hoàn toàn** theo cách một kiến trúc microservices hướng production thường cố gắng đạt được. Hiện tại các bảng nằm trong cùng PostgreSQL và các service dùng chung thư viện schema/database; điều này khiến việc tách, triển khai hoặc thay đổi dữ liệu độc lập về sau khó hơn. Khi đã hiểu rõ Kafka, có thể nâng cấp dần: giới hạn quyền truy cập theo service, tách schema hoặc database, rồi xử lý đồng bộ dữ liệu và tính nhất quán. Không cần làm tất cả ngay trong bài tập này.

## 4. Công nghệ

- Node.js `22.22.3` (phiên bản ghi trong `.nvmrc`).
- pnpm, NestJS, TypeScript.
- PostgreSQL 16, Drizzle ORM và Drizzle Kit.
- KafkaJS / NestJS Kafka transport, Kafka và ZooKeeper.
- Docker Compose; Redis và MailHog được khai báo trong Compose để tiện thực hành sau này.

Redis hiện chưa tích hợp vào luồng ứng dụng. MailHog nhận email từ Notification Service.

## 5. Yêu cầu trước khi chạy

Cài đặt các công cụ sau:

1. Git.
2. Node.js `22.22.3` và nvm (khuyến nghị, vì dự án có `.nvmrc`).
3. Corepack/pnpm tương thích với package manager của dự án.
4. Docker Desktop (hoặc Docker Engine có Docker Compose).

Kiểm tra phiên bản sau khi mở terminal tại thư mục dự án:

```bash
nvm use
node --version
pnpm --version
```

`node --version` cần trả về `v22.22.3`. Nếu máy chưa bật Corepack, có thể chạy `corepack enable` rồi kiểm tra lại pnpm. Không cần cài Kafka hoặc PostgreSQL riêng nếu dùng các container trong Compose.

## 6. Cài đặt lần đầu

Chạy tại thư mục gốc repository:

```bash
pnpm install
```

Nếu pnpm báo một package bị chặn bởi chính sách minimum release age, đó là chính sách cài dependency của workspace, không nhất thiết là lỗi trong source. Không nên tắt chính sách này toàn cục; xử lý theo thông báo cụ thể và cấu hình hiện có của repository.

## 7. Cấu hình .env

Tạo file `.env` tại thư mục gốc (cùng cấp `package.json`) nếu chưa có. Không commit file này và không chia sẻ giá trị secret. Ví dụ cho môi trường local dùng đúng các cổng/giá trị database trong `docker-compose.yaml`:

```dotenv
DATABASE_URL=postgresql://ticket:ticket_password@localhost:5432/ticket
JWT_SECRET=thay-bang-mot-chuoi-bi-mat-dai-va-ngau-nhien
KAFKA_BROKER=localhost:9093
KAFKA_CLIENT_ID=ticket-micro-client
```

Giải thích:

- `DATABASE_URL`: chuỗi kết nối PostgreSQL từ máy host. User/password/database phải khớp với cấu hình Compose.
- `JWT_SECRET`: khóa ký JWT. Giá trị mặc định trong source chỉ phục vụ cấu hình dự phòng/dev; hãy tự đặt secret riêng, không dùng ví dụ này cho production.
- `KAFKA_BROKER`: khi NestJS chạy trực tiếp trên máy host, dùng `localhost:9093`.
- `KAFKA_CLIENT_ID`: ID client Kafka; có thể giữ mặc định cho local.
- `OBSERVE_APP_KEY` và `OBSERVE_APP_SECRET`: tùy chọn nếu muốn liên kết NestJS Observe. Không cần để chạy luồng cốt lõi. Có thể liên kết bằng `npx @nestjs/observe link`; lệnh này sẽ yêu cầu xác nhận trên trình duyệt và tự ghi cặp khóa vào `.env`.

Khi Nest CLI hỏi có source file `.env` hay không, chọn **Yes**. Nếu ứng dụng báo thiếu `DATABASE_URL` hoặc kết nối DB dùng giá trị không đúng, hãy dừng các tiến trình Nest đang chạy, xác nhận `.env` ở đúng thư mục gốc, rồi chạy lại và chấp nhận nạp dotenv. Tuyệt đối không dán secret thật vào issue hoặc log công khai.

> Nếu chạy ứng dụng NestJS bên trong Docker sau này, `localhost` bên trong container không trỏ tới container PostgreSQL/Kafka. Khi đó cần cấu hình hostname dịch vụ Compose (ví dụ `postgres:5432`, `kafka:29092`) và chuyển các app URL sang địa chỉ nội bộ phù hợp. Hướng dẫn hiện tại chạy app trên host nên dùng các địa chỉ `localhost` ở trên.

## 8. Chạy hạ tầng bằng Docker Compose

Khởi động PostgreSQL, Kafka, ZooKeeper và các công cụ phụ trợ:

```bash
docker compose up -d
```

Kiểm tra container:

```bash
docker compose ps
```

Các địa chỉ local:

| Thành phần | Địa chỉ từ máy host | Ghi chú |
|---|---|---|
| PostgreSQL | `localhost:5432` | DB `ticket`; giá trị khởi tạo nằm trong Compose. |
| Kafka | `localhost:9093` | Bootstrap server cho ứng dụng chạy trên host. |
| Kafka trong mạng Compose | `kafka:29092` | Dùng từ container cùng mạng Compose, không dùng cho app chạy trực tiếp trên host. |
| Kafka UI | `http://localhost:8080` | Xem cluster, topic và consumer group. |
| ZooKeeper | `localhost:2181` | Kafka Compose hiện tại dùng ZooKeeper. |
| Redis | `localhost:6379` | Hạ tầng phụ trợ; app chưa dùng. |
| MailHog SMTP | `localhost:1025` | Notification Service gửi email thử nghiệm. |
| MailHog UI | `http://localhost:8025` | Giao diện xem email thử nghiệm. |

Compose **không khởi động** API Gateway/Auth/Events. Hãy giữ Docker Compose chạy, sau đó mở terminal riêng cho từng NestJS app. Khi muốn dừng hạ tầng:

```bash
docker compose down
```

Lệnh trên giữ lại dữ liệu trong named volumes. Muốn xóa cả dữ liệu PostgreSQL/Kafka/ZooKeeper/Redis local để bắt đầu lại, cần chủ động dùng `docker compose down -v`; thao tác này xóa dữ liệu trong các volume, hãy kiểm tra kỹ trước khi chạy.

## 9. Đồng bộ schema database

Sau khi PostgreSQL đã chạy và `.env` có `DATABASE_URL`, chạy lệnh sau từ thư mục gốc:

```bash
npx drizzle-kit push
```

Drizzle Kit đọc cấu hình tại `drizzle.config.ts`, lấy schema từ `libs/database/src/schema` và đồng bộ trực tiếp cấu trúc database dev. Schema hiện định nghĩa các bảng `users`, `events`, `tickets` cùng enum và quan hệ liên quan.

**Lưu ý từ kiểm tra kiến trúc:** các schema đang spread hàm `timestamps` thay vì gọi `timestamps()`, nên không được giả định các cột audit chung `createdAt/updatedAt` đã được khai báo. Database hiện có có thể khác source; xem [data architecture](docs/architecture/04-data-architecture.md) trước khi xác nhận thay đổi schema. `push` không sửa lỗi khai báo trong source.

`push` tiện cho học tập và phát triển local, nhưng không đồng nghĩa với quy trình migration versioned phù hợp production. Đọc kỹ thay đổi Drizzle Kit đề xuất trước khi xác nhận; không chạy trên database có dữ liệu quan trọng nếu chưa có backup và chưa hiểu tác động. Nếu lệnh báo thiếu `DATABASE_URL`, kiểm tra `.env`, thư mục hiện tại và giá trị kết nối PostgreSQL.

## 10. Chạy các ứng dụng NestJS

Trước khi chạy ứng dụng, khởi động hạ tầng bằng Docker Compose, đồng bộ schema database bằng `npx drizzle-kit push` nếu đây là lần chạy đầu, và xác nhận `.env` đã được cấu hình. Sau đó, chạy **một lệnh** từ thư mục gốc để mở tất cả NestJS app ở chế độ watch:

```bash
pnpm start:dev
```

Lệnh này chạy API Gateway, Auth Service, Events Service, Ticket Service và Notification Service cùng lúc. Log của từng app có nhãn riêng. Nhấn `Ctrl+C` để dừng tất cả; nếu một app thoát, các app còn lại cũng sẽ được dừng để tránh trạng thái chạy thiếu service.

Các cổng hiện tại: Gateway `3000`, Auth `3001`, Events `3003`, Tickets `3004`, Notifications `3006`. Client gọi Gateway tại `http://localhost:3000`. Cần có PostgreSQL và Kafka hoạt động trước khi khởi chạy vì một số app kết nối tới chúng trong quá trình bootstrap. Không chạy thêm bản sao Auth/Events/Tickets song song; chúng có thể tham gia cùng consumer group Kafka và gây rebalance.

Để chạy riêng một app trong lúc phát triển, vẫn có thể dùng `pnpm exec nest start <tên-project> --watch`, ví dụ `pnpm exec nest start api-gateway --watch`.

Build project mặc định là **API Gateway**, không phải toàn bộ service:

```bash
pnpm build
```

Muốn build một service khác, dùng `pnpm exec nest build <tên-project>`, ví dụ `pnpm exec nest build tickets-service`.

### Frontend React để học Kafka

Sau `pnpm install`, chạy backend như trên, rồi mở **terminal thứ hai**:

```bash
nvm use
pnpm start:ui
```

Mở **http://127.0.0.1:5173**. Frontend dùng React + TypeScript + CSS, không có tài khoản giả hoặc dữ liệu mock:

1. Chọn **Create account** rồi đăng ký. Xem request HTTP trong panel bên phải; mở Kafka UI để tìm `user.registered`, sau đó mở MailHog để xem email chào mừng.
2. **Sign in** bằng tài khoản vừa tạo. Login trả JWT nhưng **không** phát `user.login`. JWT chỉ giữ trong memory; refresh trang hoặc sign out sẽ cần đăng nhập lại.
3. Chọn **Create an event**, nhập ngày/địa điểm/số chỗ/giá rồi **Create draft**. Thao tác này phát `event.created`; hiện không có notification handler cho topic này.
4. Nhấn **Publish event** trong danh sách draft. Publish không phát Kafka event; sự kiện sẽ xuất hiện trong **Discover events**.
5. Chọn số lượng (1–10) rồi **Get tickets**. Vé được lưu `CONFIRMED`; service phát `ticket.purchased`, Notification Service gửi email xác nhận.
6. Trong **My tickets**, chọn **Cancel ticket** và xác nhận. Theo dõi `ticket.cancelled` và email hủy.

Panel **HTTP activity** giữ 8 request gần nhất và cho xem response thực tế; không lưu password/header Authorization/token login. Panel ưu tiên request thao tác thay vì các GET refresh tự động. **Expected Kafka side effect** chỉ là giải thích code: HTTP thành công không chứng minh broker đã nhận message hoặc consumer đã gửi email. Kiểm tra Kafka UI tại http://localhost:8080 (topic messages và group `notifications-consumer-group-server`; Nest thêm suffix `-server`), rồi MailHog tại http://localhost:8025.

Giá trên UI là USD; API lưu số nguyên theo **cent** (ví dụ `$2.50` là `250`). Không thu tiền thật. Capacity trên thẻ sự kiện là tổng số chỗ, không phải số vé còn lại; backend kiểm tra lúc mua và UI hiển thị lỗi nếu hết chỗ.

Để học consumer lag: chạy từng Nest app trong terminal riêng, dừng **chỉ Notification Service**, mua vé, kiểm tra message trong Kafka UI rồi khởi động lại Notification Service để nó xử lý tiếp. Không dùng `pnpm start:dev` cho bài tập dừng một service vì script đó dừng tất cả khi một app thoát.

Source chính:

- [`frontend/src/App.tsx`](frontend/src/App.tsx): form, state và luồng thao tác.
- [`frontend/src/api.ts`](frontend/src/api.ts): HTTP client và xử lý lỗi.
- [`frontend/src/LearningPanel.tsx`](frontend/src/LearningPanel.tsx): giải thích producer/topic/consumer.
- [`frontend/src/styles.css`](frontend/src/styles.css): responsive layout.

Vite proxy `/api/*` tới Gateway `http://localhost:3000`, bỏ prefix `/api`; browser không gọi trực tiếp service hoặc Kafka, không cần bật CORS cho development. Có thể đổi đích bằng `API_GATEWAY_URL=http://localhost:3000 pnpm start:ui`. Gateway hỗ trợ `AUTH_SERVICE_URL`, `EVENTS_SERVICE_URL`, `TICKETS_SERVICE_URL` nếu cần đổi địa chỉ downstream.

Build backend **trước** frontend vì Nest có thể dọn thư mục `dist`:

```bash
pnpm build
pnpm build:ui
pnpm preview:ui
```

Frontend được build vào `dist/frontend`. Preview dùng để kiểm tra local và vẫn cần backend; khi deploy thật, static server phải route `/api/*` tới Gateway (bỏ `/api`). Nest không tự serve frontend.

Test tập trung:

```bash
pnpm exec vitest run frontend/src/api.spec.ts frontend/src/LearningPanel.spec.ts apps/api-gateway/src/proxy/proxy.middleware.spec.ts
```

## 11. API hiện có

Các route bên dưới được gọi qua Gateway tại `http://localhost:3000`.

### Auth

| Method | Đường dẫn | Mô tả |
|---|---|---|
| `POST` | `/auth/register` | Tạo tài khoản. |
| `POST` | `/auth/login` | Đăng nhập và nhận JWT theo response hiện tại của service. |
| `GET` | `/auth/profile` | Lấy profile; gửi JWT trong header `Authorization: Bearer <token>`. |

### Events

| Method | Đường dẫn | Mô tả |
|---|---|---|
| `GET` | `/events` | Danh sách sự kiện đã xuất bản. |
| `GET` | `/events/:id` | Chi tiết sự kiện. |
| `GET` | `/events/my-events` | Sự kiện của người dùng đang đăng nhập; cần JWT. |
| `POST` | `/events` | Tạo sự kiện; cần JWT. |
| `PUT` | `/events/:id` | Cập nhật; cần JWT và quyền phù hợp. |
| `POST` | `/events/:id/publish` | Xuất bản; cần JWT và quyền phù hợp. |
| `POST` | `/events/:id/cancel` | Hủy; cần JWT và quyền phù hợp. |

### Tickets

Tất cả route `/tickets` cần `Authorization: Bearer <JWT>`.

| Method | Đường dẫn | Mô tả |
|---|---|---|
| `POST` | `/tickets/purchase` | Body `{ "eventId": "<UUID>", "quantity": 1 }`; trả `{ message, ticket }`. |
| `GET` | `/tickets/my-tickets` | Trả mảng vé của người dùng. |
| `GET` | `/tickets/:id` | Chi tiết vé của người dùng. |
| `POST` | `/tickets/:id/cancel` | Hủy vé; trả `{ message }`. |
| `POST` | `/tickets/check-in` | Body `{ "ticketCode": "<code>" }`; chỉ người tổ chức sự kiện. |
| `GET` | `/tickets/event/:eventId` | Vé của sự kiện; chỉ người tổ chức sự kiện. |

Các request tạo/cập nhật cần body theo DTO trong `libs/common/src/dto`. Với các route được bảo vệ, gửi header `Authorization: Bearer <JWT>`. Gateway xác thực JWT và chuyển thông tin định danh sang Events/Ticket Service qua các header nội bộ `x-user-id` và `x-user-role`, không tin header định danh do client gửi.

Gateway hiện luôn chuyển role `USER`; JWT login chỉ chứa `sub/email`, không có role claim. Events/Tickets tin các header nội bộ và chưa tự xác thực JWT khi bị gọi trực tiếp. Đây là giới hạn của implementation local, không phải ranh giới bảo mật production; xem [authentication diagram](docs/architecture/diagrams/07-authentication-flow.html) và [findings](docs/architecture/07-architecture-findings.md).

Ví dụ đăng ký (thay email/password bằng giá trị thử nghiệm của bạn):

```bash
curl -X POST http://localhost:3000/auth/register \
  -H 'Content-Type: application/json' \
  -d '{"email":"learner@example.com","password":"your-test-password","name":"Learner"}'
```

Login trả `{ access_token, users: { id, email, name, role } }`; đăng ký trả `{ message, userId }` và không tự đăng nhập. Các interface/forwarding class cũ trong Gateway có thể khác hợp đồng này, nhưng `TicketsModule` cũ không được import vào AppModule đang chạy. Xem [API catalog](docs/architecture/02-microservices-catalog.md) và response thực tế, không lấy scaffold cũ làm hợp đồng API.

## 12. Kafka trong dự án

Kafka broker trong Compose có hai địa chỉ advertised:

- Ứng dụng NestJS chạy trên host: `localhost:9093`.
- Ứng dụng/container trong mạng Compose: `kafka:29092`.

Không đổi lẫn hai địa chỉ này: Kafka trả địa chỉ broker advertised cho client, nên dùng sai listener có thể khiến kết nối ban đầu thành công nhưng các lần kết nối tiếp theo thất bại.

Events Service phát `event.created`, `event.updated`, `event.cancelled`; Auth phát `user.registered`; Ticket Service phát `ticket.purchased`, `ticket.cancelled`, `ticket.checked-in`. Notification Service dùng `@EventPattern` để tiêu thụ `user.registered`, `ticket.purchased`, `ticket.cancelled` và gửi email. Các topic còn lại (như payment) chỉ được khai báo; tên topic **không có nghĩa** đã tồn tại producer hoặc consumer. Login và publish sự kiện không phát Kafka event.

Các topic `event.*` và `ticket.checked-in` đã có producer nhưng chưa có consumer trong source. Hủy sự kiện không tự hủy vé hoặc gửi email cho người mua. EmailService log lỗi SMTP rồi không rethrow, nên consumer handler kết thúc không đồng nghĩa email đã được gửi; chưa có retry/DLQ/deduplication được cấu hình trong ứng dụng. [Communication matrix](docs/architecture/03-service-communication.md) liệt kê payload và subscriber của từng topic.

Mở Kafka UI tại `http://localhost:8080` để quan sát cluster. Topic có thể chỉ xuất hiện sau khi broker nhận message đầu tiên, tùy cấu hình Kafka/UI.

## 13. Kiểm tra và test

Các lệnh test hiện có trong `package.json`:

```bash
pnpm test
pnpm test:e2e
pnpm test:cov
```

Build hiện tại đã được kiểm tra thành công trong môi trường phát triển. Tuy nhiên, test có thể còn expectation cũ hoặc chưa phản ánh đầy đủ các response/luồng tích hợp hiện tại; không xem việc build thành công là xác nhận toàn bộ nghiệp vụ đã hoàn chỉnh. Khi sửa một service, nên chạy test tập trung của service đó và kiểm tra lại luồng qua Gateway.

## 14. Khắc phục lỗi thường gặp

### Không kết nối được PostgreSQL

- Chạy `docker compose ps` và xác nhận `ticket-postgres` đang hoạt động.
- Xác nhận port `5432` trên máy không bị một PostgreSQL khác chiếm.
- Khi app chạy trên host, `DATABASE_URL` phải dùng `localhost:5432`, không phải `postgres:5432`.
- Kiểm tra đã chọn Yes khi Nest CLI hỏi source `.env` chưa.

### Không kết nối được Kafka

- App chạy host dùng `KAFKA_BROKER=localhost:9093`.
- Kafka UI/container dùng địa chỉ nội bộ `kafka:29092`.
- Kiểm tra `ticket-kafka` đã healthy/running và thử mở Kafka UI.

### Bảng chưa tồn tại

Chạy `npx drizzle-kit push` từ thư mục gốc sau khi database đã khởi động và `.env` đã có kết nối đúng.

### Port đang được sử dụng

Dừng tiến trình app/container cũ đang giữ cổng `3000`, `3001`, `3003`, `5432`, `9093` hoặc đổi cấu hình port tương ứng. Không khởi động trùng nhiều app trong các terminal mà quên dừng tiến trình trước.

### `pnpm` hoặc Node không đúng phiên bản

Chạy `nvm use` tại thư mục dự án để chuyển về Node version trong `.nvmrc`, rồi kiểm tra lại `node --version` và `pnpm --version`.

## 15. Hướng phát triển sau này

Các phần dự định để học tiếp, chưa được xem là chức năng hiện có:

1. Bảo đảm ghi DB và phát event tin cậy bằng transactional outbox.
2. Thực hành retry, idempotency và xử lý lỗi consumer.
3. Bổ sung luồng thanh toán và xử lý tình huống nhiều người mua cùng lúc.
4. Bổ sung kiểm thử tích hợp end-to-end giữa Gateway, service, PostgreSQL và Kafka.
5. Khi đã hiểu các luồng trên, cân nhắc tách ranh giới database của từng service và chuyển cấu hình sang môi trường triển khai phù hợp.

Redis, thanh toán và nhiều topic đã khai báo có thể là đề tài thực hành sau; chúng chưa được mô tả như tính năng đã hoàn thành.
