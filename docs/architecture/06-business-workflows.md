# 06. Business workflows

## Reading the sequences

The browser actor includes React and its same-origin Vite forwarding hop. Gateway is shown separately. Workflow sequences end at the broker for emitted messages; [background processing](diagrams/08-background-processing.html) shows the independent consumer, and the [notification sequence](diagrams/06-business-workflows/07-notification-delivery.html) shows downstream SMTP handling.

Sequence diagrams show call order, not guaranteed wall-clock delivery order. DB query groups may be collapsed into a labelled message, with actual operations listed below. Kafka sends are not awaited for completion, so consumer delivery can race the HTTP response.

## 1. Registration and welcome side effect

1. React submits email/password/name through Vite and Gateway.
2. Auth validates DTO, queries users by email, and throws 409 if found.
3. Auth hashes password with bcrypt cost 10, inserts user, obtains generated ID.
4. Auth invokes `emit(user.registered)` carrying userId/email/name/epoch timestamp.
5. HTTP returns `{message,userId}`; UI switches to login, not an automatically authenticated session.
6. Independently, Notifications reads the event and sends welcome email via SMTP.

Evidence: [App.authenticate](../../frontend/src/App.tsx), [Auth controller](../../apps/auth-service/src/auth-service.controller.ts), [Auth.register](../../apps/auth-service/src/auth-service.service.ts), [notification handlers](../../apps/notifications-service/src/notifications-service.controller.ts). DTO failures are 400; email failure is only logged. [Sequence](diagrams/06-business-workflows/01-registration.html).

## 2. Event creation and publication

1. Auth login returns a 1-day JWT with sub/email; React keeps it in memory.
2. Create draft: Gateway verifies JWT, forwards verified user ID; Events validates DTO, inserts event using schema default DRAFT, emits `event.created`, returns event row.
3. Publish: separate HTTP call; Events loads event, checks organizer or ADMIN, writes PUBLISHED, returns row. No publication event is emitted.
4. Frontend reloads available/owned events and tickets through three GET calls.

The service has no role requirement to become an organizer, and Gateway supplies USER even for accounts whose profile role is ADMIN. Not-found -> 404; wrong organizer -> 403; invalid DTO/UUID -> 400. Evidence: [App.createEvent / publish button](../../frontend/src/App.tsx), [Gateway](../../apps/api-gateway/src/proxy/proxy.middleware.ts), [Events.create/publish](../../apps/events-service/src/events-service.service.ts). [Create sequence](diagrams/06-business-workflows/02-event-creation.html), [publish sequence](diagrams/06-business-workflows/03-event-publication.html).

## 3. Purchase and confirmation side effect

1. Browser sends `{eventId,quantity}` with bearer token.
2. Gateway authenticates; Tickets validates quantity 1-10 and UUID v4.
3. Tickets performs three sequential queries: event, buyer email, SUM(CONFIRMED ticket quantity).
4. Missing event/user -> 404; unpublished event/insufficient capacity -> 400.
5. Compute `event.price * quantity`; insert ticket as CONFIRMED with generated unique code.
6. Invoke `emit(ticket.purchased)` with email, title, amount, quantity, code and identifiers.
7. Return `{message,ticket}`; UI shows My tickets and refreshes lists.
8. Independently, Notifications sends confirmation using payload values.

Evidence: [Tickets.purchase](../../apps/tickets-service/src/tickets-service.service.ts), [purchase DTO](../../libs/common/src/dto/purchase-ticket.dto.ts), [App.purchase](../../frontend/src/App.tsx), [sendTicketPurchasedEmail](../../apps/notifications-service/src/notifications-service.service.ts). No payment is performed and no capacity reservation transaction exists. [Sequence](diagrams/06-business-workflows/04-ticket-purchase.html).

## 4. Ticket cancellation

1. UI asks the user to confirm cancellation.
2. Gateway verifies JWT. Tickets loads ticket, checks user ownership and state.
3. Missing -> 404; wrong owner -> 403; CANCELLED/CHECKED_IN -> 400.
4. Load user email, update ticket to CANCELLED, invoke `emit(ticket.cancelled)`.
5. Return `{message}`; refresh ticket display. Consumer sends cancellation email later.

Evidence: [App cancellation controls](../../frontend/src/App.tsx), [Tickets.cancel](../../apps/tickets-service/src/tickets-service.service.ts), [notification cancellation handler](../../apps/notifications-service/src/notifications-service.controller.ts). No refund occurs; no payment flow exists. [Sequence](diagrams/06-business-workflows/05-ticket-cancellation.html).

## 5. Organizer check-in

1. An API client (Postman/curl; **no frontend check-in form**) sends ticketCode.
2. Gateway verifies JWT; Tickets validates code, loads ticket and event.
3. Only event organizer may check in; missing -> 404, wrong organizer -> 403, cancelled/already checked-in -> 400.
4. Update CHECKED_IN and checkedInAt; invoke `emit(ticket.checked-in)`.
5. Return `{message,ticket}`. No consumer handles this event.

Evidence: [Tickets controller](../../apps/tickets-service/src/tickets-service.controller.ts), [checkIn](../../apps/tickets-service/src/tickets-service.service.ts), [Postman collection](../EventFlow.postman_collection.json), complete [App](../../frontend/src/App.tsx). [Sequence](diagrams/06-business-workflows/06-ticket-check-in.html).

## 6. Background email delivery

Kafka dispatches one of three configured topics to a Notifications handler. The handler awaits the application service, which builds HTML and awaits EmailService. EmailService awaits Nodemailer SMTP send but catches/logs errors without rethrowing. Thus handler completion is not an email-delivery guarantee and does not implement retry/DLQ behavior.

Evidence: [startup](../../apps/notifications-service/src/main.ts), [controller](../../apps/notifications-service/src/notifications-service.controller.ts), [email service](../../apps/notifications-service/src/email.service.ts). [Sequence](diagrams/06-business-workflows/07-notification-delivery.html).

## Other verified flows

- Login/profile: bcrypt credential validation or Passport JWT + database profile lookup; no Kafka emit.
- Public event list returns only published events; public ID lookup can return other statuses.
- Event update emits only changed field names, not a complete state projection.
- Event cancel emits a topic with no handler; no propagation to ticket records or buyer emails.
- My tickets is a live ticket-event SQL join, not a Kafka-maintained read model.

Evidence: [Auth service](../../apps/auth-service/src/auth-service.service.ts), [Events service](../../apps/events-service/src/events-service.service.ts), [Tickets service](../../apps/tickets-service/src/tickets-service.service.ts). These are included in the API catalog/communication matrix rather than adding repetitive diagrams.
