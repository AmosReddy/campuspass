# ADR-0006: Free-tier deployment

- **Status:** Accepted
- **Date:** 2026-12-02

## Context
The v1 release must be live on the internet at no cost, with every phase deployed automatically after it
is merged. `CLAUDE.md` targets Vercel, Render, Neon, Upstash, Cloudflare R2 and Resend — but some of those
don't fit "free, no card, no domain" today.

## Decision
| Piece | Host | Why |
|---|---|---|
| Web (Next.js) | **Vercel** Hobby | Built for Next.js, deploys every push, no card. |
| API + worker | **Render** free web service, **one Docker container running both processes** | Render's background workers aren't free. The code stays two separate apps; only the container is shared (`infra/render/start.sh`). |
| Postgres | **Neon** free | Serverless Postgres, no card. App uses the pooled URL, migrations the direct URL. |
| Redis | **Render Key Value** free | Same network as the API. (Upstash's free command limit is too low for BullMQ's polling.) |
| Posters | **Supabase Storage** (S3 API) | Free 1 GB without a card (R2 asks for a payment method). Only `S3_*` env vars change. |
| Email | **Gmail SMTP** with an app password | Free, no domain needed (Resend requires owning a domain). Swapping later = changing `SMTP_*` vars. |

Supporting decisions:
- **Same-origin API through a Next.js rewrite** (`/api/v1/*` → Render). The refresh token is an httpOnly
  cookie; if the browser called `*.onrender.com` from `*.vercel.app` the cookie would be third-party and
  blocked. Used locally too, so dev = prod.
- **`TRUST_PROXY_HOPS=2`** in production (Vercel → Render) so rate limits see each user's real IP, not Vercel's.
- **Keep-awake ping** (GitHub Actions every 14 min) because Render free sleeps after 15 min idle.
- **Render deploys only after CI passes** (`autoDeployTrigger: checksPass`); migrations run at container
  start (`prisma migrate deploy`) before the API accepts traffic.
- Production starts **empty** (no seed): the demo seed uses real college names, which must not appear on a
  public site as if they were real accounts.

## Alternatives considered
- **Run jobs inside the API process** — simpler, but mixes concerns and loses independent scaling later.
- **Fly.io / Railway** — no longer have always-free tiers.
- **Calling the API cross-origin with `SameSite=None` cookies** — blocked by Safari and privacy settings.

## Consequences
- Free-tier limits: Render 512 MB RAM and ~1 minute cold starts if the ping stops; Render Key Value has no
  persistence (a restart can drop queued jobs — the hold sweeper recovers holds; an email-resend sweeper is added in Phase 4);
  Gmail ~500 emails/day; Neon 0.5 GB.
- Moving to paid/scalable hosting later means changing env vars and splitting the container into two
  services — no code changes.
