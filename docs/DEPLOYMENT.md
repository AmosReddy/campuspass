# Deploying CampusPass (free tier)

Why these hosts: [ADR-0006](adr/0006-free-tier-deployment.md). You do this **once**; after that every merge
to `main` deploys automatically (Render waits for CI to pass).

> 🔒 Secrets (passwords, keys, connection strings) go **only** into the host dashboards — never into git,
> chat, or screenshots.

Order: **1 Neon → 2 Supabase → 3 Gmail → 4 Render → 5 Vercel → 6 finish.**

## 1. Database — Neon
1. Sign up at https://neon.tech with GitHub.
2. **Create project** → name `campuspass`, Postgres **17**, region **AWS Asia Pacific (Singapore)**.
3. On the dashboard click **Connect**:
   - with **Connection pooling ON** → copy the URL → this is `DATABASE_URL`.
   - with **Connection pooling OFF** → copy the URL → this is `DIRECT_DATABASE_URL`.

## 2. Poster storage — Supabase
1. Sign up at https://supabase.com → **New project** `campuspass`, region **South Asia (Mumbai)** or Singapore. Save the database password somewhere safe (we don't use it).
2. **Storage → New bucket** → name `campuspass-posters`, turn **Public bucket ON** → Save.
3. **Storage → Settings (S3 Connection)** → copy the **Endpoint** (`S3_ENDPOINT`) and **Region** (`S3_REGION`).
4. Same page → **New access key** → copy **Access key ID** (`S3_ACCESS_KEY`) and **Secret** (`S3_SECRET_KEY`).
5. `S3_PUBLIC_URL` = `https://<project-ref>.supabase.co/storage/v1/object/public/campuspass-posters`
   (the project ref is the first part of your Supabase URL).

## 3. Email — Gmail app password
1. https://myaccount.google.com/security → turn on **2-Step Verification** (required for app passwords).
2. https://myaccount.google.com/apppasswords → name it `CampusPass` → **Create** → copy the 16-letter password
   (spaces don't matter). This is `SMTP_PASS`. `SMTP_USER` = your Gmail address.
3. `MAIL_FROM` = `CampusPass <your.address@gmail.com>` (must be the same Gmail address).

## 4. API + worker + Redis — Render
1. Sign up at https://render.com with GitHub and allow access to the `campuspass` repo.
2. **New → Blueprint** → pick `AmosReddy/campuspass` → Render reads `render.yaml` and shows
   `campuspass-api` + `campuspass-redis`.
3. Fill the asked values from steps 1–3. For `WEB_ORIGIN` enter `https://campuspass.vercel.app` for now
   (fix it in step 6 if Vercel gives a different URL).
4. **Apply**. The first build takes ~5 min. When it's live, open
   `https://campuspass-api.onrender.com/api/v1/health/ready` → `{"status":"ok",...}`.
   (Your exact URL is shown at the top of the service page.)

## 5. Web — Vercel
1. Sign up at https://vercel.com with GitHub → **Add New → Project** → import `campuspass`.
2. **Root Directory** → `apps/web` (Vercel reads `apps/web/vercel.json` for install/build commands).
3. **Environment Variables**:
   - `NEXT_PUBLIC_API_URL` = `/api/v1`
   - `API_ORIGIN` = your Render URL, e.g. `https://campuspass-api.onrender.com`
4. **Deploy** → open the URL it gives you.

## 6. Finish
1. If Vercel's URL differs from what you put in `WEB_ORIGIN`, update it in Render → `campuspass-api` →
   Environment → save (Render redeploys).
2. Tell Claude your two URLs; it sets the GitHub repository variable `API_HEALTH_URL` for the keep-awake ping
   and runs the live checks. (Or yourself: `gh variable set API_HEALTH_URL --body https://…/api/v1/health/live`.)

## Day-to-day
- Merge a PR to `main` → CI runs → Vercel deploys web; Render deploys API + worker after CI passes and runs
  migrations on start.
- Logs: Render service → **Logs**; Vercel project → **Logs**.
- Roll back: Render → **Deploys** → pick an earlier deploy → **Rollback**; Vercel → **Deployments** → **Promote**.
