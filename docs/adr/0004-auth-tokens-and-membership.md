# ADR-0004: Authentication tokens and college membership

- **Status:** Accepted
- **Date:** 2026-11-30

## Context
Students and college admins log in from the browser. Some events are only for students of one college,
but the prototype has no email verification yet.

## Decision
**Tokens**
- **Access token:** JWT (HS256), 15 minutes, held **in memory** by the web app (never localStorage), sent
  as `Authorization: Bearer`. Stateless — verified without a database call.
- **Refresh token:** random 32 bytes, stored only as a SHA-256 hash, sent as an **httpOnly, SameSite=Lax**
  cookie scoped to `/api/v1/auth`, 30 days. **Rotated on every use**; presenting an already-rotated
  token revokes the whole token family (theft detection).
- Passwords hashed with **argon2id**; unknown emails take as long as wrong passwords.

**Membership ("is this student from College X?")**
- A student is a member of the college whose official email domain **exactly** matches their account
  email's domain (`asha@vit.ac.in` → `vit.ac.in`). The college picked in the signup dropdown is only a
  profile field. Membership is carried in the access token (`mc` claim) and refreshed every 15 minutes.

**Authorization**
- A global guard makes every route private unless marked `@Public()`, and checks `@Roles(...)`.
- Scope checks (e.g. "admin of the college that owns THIS event") are done in services, returning
  **404** for other colleges' resources so their existence isn't revealed.

## Alternatives considered
- **Sessions in Redis** — easy revocation, but every request needs Redis.
- **Trusting the dropdown** — anyone could see any college's private events.
- **Email OTP now** — the real fix; planned for Phase 1. Domain match is the free, no-infrastructure
  step before it, and the OTP flow will reuse the same membership rule.

## Consequences
- Logging out on one device doesn't kill other devices' access tokens until they expire (≤15 min).
- Students using personal email see only open events; the UI tells them how to fix that.
