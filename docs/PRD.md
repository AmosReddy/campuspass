# CampusPass — Product Requirements Document

> Discover, register for, and attend events across colleges.
> This document describes WHAT we are building and WHY. `CLAUDE.md` describes HOW we build it.

---

## 1. Problem

Colleges constantly run cultural fests, hackathons, workshops, tech talks and competitions. Today:

- Event information is scattered across Instagram pages, WhatsApp groups and notice boards.
- Students miss events in their own college and rarely discover open events at nearby colleges.
- Registration is handled with Google Forms, manual UPI screenshots and paper lists at the gate — slow, error-prone and easy to fake.
- Popular events (limited-seat workshops, big hackathons) fill up in minutes, and ad-hoc systems oversell seats or lose payments.

## 2. Solution

A single platform where **verified colleges** publish their events and **students from any institution** can:

1. Discover events that match their interests (search, filters, location, personalized feed).
2. Register (individually or as a team), and pay if the event is paid.
3. Receive a signed QR ticket by email.
4. Check in at the venue with a single scan.
5. Receive a verifiable participation certificate afterwards.

The engineering core is **correctness under pressure**: no event is ever oversold, no student is charged twice, and no paid student is left without a ticket — even when thousands of students register in the same minute.

---

## 3. Users and Roles

| Role | Description | Key permissions |
|---|---|---|
| **Platform Admin** | Runs CampusPass | Verify/reject colleges, handle reports, view platform health |
| **College Admin** | Represents one college | Manage college profile, add/remove organizers |
| **Organizer** | Club/event coordinator of a college | Create/manage events, view registrations, analytics, announcements, assign volunteers |
| **Volunteer** | Gate staff for a specific event | Scan and validate tickets for that event only |
| **Student** | Attendee from any institution | Browse, register, pay, manage tickets, join teams, get certificates |

A single user account may hold multiple roles (e.g., a student who is also an organizer for their club). Roles are scoped (e.g., Organizer *of College X*, Volunteer *for Event Y*).

---

## 4. Core User Flows

### 4.1 College onboarding
1. College admin signs up and submits the college profile (name, address, location, official email domain, proof document).
2. Platform admin reviews and approves or rejects.
3. Only approved colleges can publish events.

### 4.2 Student onboarding
1. Student signs up (email/password or Google).
2. Selects their institution and interests (tags: AI, web dev, robotics, dance, music, design, etc.).
3. Verifies their college email (OTP or link) → marked as a verified student of that college. Required for "own college only" events.

### 4.3 Event creation (organizer)
1. Create event: title, description, poster, category, tags, venue, location, start/end time, registration open/close time.
2. Configure: capacity, price (free/paid), visibility (open to all / own college only), individual vs team (min/max team size), custom registration questions, cancellation/refund policy.
3. Save as draft → publish. Published events become searchable.

### 4.4 Registration and payment (student)
1. Student opens the event and clicks Register.
2. System places a **temporary hold** on one spot (e.g., 10 minutes).
3. Free event → registration confirmed immediately.
4. Paid event → Razorpay checkout. Registration is confirmed **only** after a verified payment webhook.
5. Hold expires if unpaid → spot is released.
6. If the event is full → student can join the **waitlist**.
7. On confirmation → background job emails a signed QR ticket.

### 4.5 Team registration (hackathons)
1. Team leader registers and creates a team → gets an invite code.
2. Members join with the code; min/max team size enforced.
3. Capacity is counted per team or per participant as configured by the organizer.

### 4.6 Waitlist
1. When a confirmed registrant cancels, the next waitlisted student is promoted automatically.
2. Promoted student gets a time-limited window to confirm/pay; otherwise the spot passes to the next person.

### 4.7 Check-in (event day)
1. Volunteer opens the scanner (installable PWA) for their assigned event.
2. Scans the QR → system validates signature, event, and that it hasn't been used.
3. Ticket marked checked-in; duplicate scans are rejected with a clear message.
4. Scanner can pre-download the attendee list and work offline, syncing check-ins later.

### 4.8 After the event
1. Certificates (PDF) generated for checked-in attendees and emailed.
2. Each certificate has a public verification URL.
3. Students can rate and give feedback.

---

## 5. Features by Phase

### Phase 1 — MVP (must ship, fully tested and deployed)
- Auth (email/password + Google), roles and scoped permissions
- College registration + admin verification
- Student profile, interests, college email verification
- Event CRUD with draft/publish, poster upload
- Event listing, search and filters (keyword, tag, college, date, free/paid)
- Individual registration with capacity holds and expiry
- Razorpay payments (test mode), webhook verification, idempotency
- QR ticket generation and email delivery
- Check-in scanner (online)
- Student dashboard (my tickets), organizer dashboard (registrations list, CSV export)

### Phase 2
- Waitlist with auto-promotion
- Team registration
- Custom registration questions
- Cancellations and refunds (including auto-refund for late payments)
- Certificates with public verification
- Organizer analytics (registrations over time, revenue, check-in rate, attendee colleges)
- Announcements to registrants (email + in-app notifications)
- "Events near me" (geospatial search)
- Live "spots left" and live check-in counts (real-time)

### Phase 3
- Personalized "For you" feed (start with tag-based scoring, upgrade to ML recommendations)
- Offline-capable scanner PWA
- Event ratings and feedback
- Reporting fake events, moderation tools
- Load testing at scale, monitoring dashboards, performance tuning

---

## 6. Non-Functional Requirements

| Area | Requirement |
|---|---|
| **Correctness** | Confirmed registrations never exceed capacity. A payment is never captured twice for the same registration. Every captured payment results in a ticket or a refund. |
| **Performance** | Event list/search p95 < 300 ms. Registration hold p95 < 500 ms under load. |
| **Scalability** | API is stateless and horizontally scalable. Target: handle 5,000 concurrent users on a popular event opening (verified with k6). |
| **Availability** | Failures in email/certificates/notifications must never block registration (async + retries). |
| **Security** | OWASP Top 10 mitigations, RBAC on every endpoint, webhook signature verification, signed QR tickets, rate limiting, no secrets in code. |
| **Privacy** | Students' personal data visible only to organizers of events they registered for. Audit log for payments and admin actions. |
| **Observability** | Structured logs with request IDs, error tracking, health checks, key business metrics (registrations, payments, failures). |
| **Maintainability** | Modular architecture, typed contracts, automated tests, CI/CD, documented decisions (ADRs). |

---

## 7. Payments Note

- Use **Razorpay in test mode** for the entire build.
- In a real deployment, money must reach each college, which needs Razorpay Route (split payments) and KYC. We do NOT implement real payouts, but the data model must link every payment to the college that should receive it, so payouts can be added later.

## 8. Out of Scope (for now)
- Real-money payouts / KYC
- Native mobile apps (the web app must be responsive; scanner is a PWA)
- Seat maps with numbered seats (campus events use capacity-based admission)
- Multi-language support
