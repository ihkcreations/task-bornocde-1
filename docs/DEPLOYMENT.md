# Deployment Guide — Vercel + Neon (step by step)

This guide assumes you already have this project running locally (see README §3). You need: a **GitHub** account, a **Vercel** account (you have both) and a free **Neon** PostgreSQL account (you'll create it below — it takes about 2 minutes).

> Why Neon: the app needs a persistent PostgreSQL database. Vercel does not host databases itself; Neon is the official Vercel Marketplace Postgres integration (free tier is plenty for the demo).

---

## 0. Before you deploy (5 minutes)

```bash
# 1. Make sure everything is committed and tests pass
git status                # should be clean
npm test                  # 79 unit tests
npm run db:seed           # fresh demo data (queue/lab orders relative to today)
npm run test:integration  # 124 checks — optional but good evidence
npm run db:seed           # re-seed so the demo data is pristine again
npm run build             # production build sanity check (optional)

# 2. Push the repository to GitHub
#    Create an empty repo on github.com (e.g. mediflow), then:
git remote add origin https://github.com/<your-username>/<repo>.git
git push -u origin main
```

Check: `.env`, `.pgdata/`, `node_modules/` and `.next/` are git-ignored and are **not** in the repository.

---

## 1. Create the Neon database

**Option A — through Vercel (recommended, fewest clicks)**

1. Open your Vercel dashboard → **Storage** (or **Integrations → Marketplace**) → **Neon** → **Install / Create Database**.
2. Sign up for Neon (GitHub login works), choose a region close to your users (e.g. Singapore / Mumbai) and a project name like `mediflow`.
3. When Vercel asks which project should use it, you can either link it to the project you create in step 3, or skip linking for now — either way you can copy the connection strings from Neon.

**Option B — directly at neon.tech**

1. Sign up at <https://neon.tech> → **New Project** → name `mediflow`, pick the region closest to your Vercel functions (Singapore is a good default for Dhaka).
2. Neon creates a default database (usually `neondb`) and role.
3. Open **Connect** (or **Connection Details**) and copy **two** connection strings:
   - **Pooled connection** — host contains `-pooler` (used by the app on Vercel).
   - **Direct connection** — no `-pooler` (used for migrations/seed; safer for DDL).

Both strings look like:

```
postgresql://<user>:<password>@ep-xxxx-xxxx-pooler.<region>.aws.neon.tech/neondb?sslmode=require
postgresql://<user>:<password>@ep-xxxx-xxxx.<region>.aws.neon.tech/neondb?sslmode=require
```

> If you use Option A and Vercel linked the database to your project automatically, it injects `DATABASE_URL` (pooled) and related `PG*` variables — you still need to run migrations/seed (next step) and set `APP_URL`.

---

## 2. Create the schema and seed data in Neon

Run these **once from your computer**, using the **direct** (non-pooler) Neon URL temporarily. Nothing is stored locally except your shell history — consider quoting the URL.

**PowerShell (Windows):**

```powershell
$env:DATABASE_URL="postgresql://...direct...@ep-xxxx.<region>.aws.neon.tech/neondb?sslmode=require"
npx prisma migrate deploy     # creates all tables, indexes, partial unique indexes
npm run db:seed               # loads the fictional demo dataset (relative to today)
```

**bash / Git Bash / macOS / Linux:**

```bash
export DATABASE_URL="postgresql://...direct...@ep-xxxx.<region>.aws.neon.tech/neondb?sslmode=require"
npx prisma migrate deploy
npm run db:seed
```

Expected output: `All migrations have been successfully applied` and `Seed complete: … appointments · … invoices … Demo accounts — password: Demo@1234`.

Notes:

- `prisma migrate deploy` only applies SQL files that are committed in `prisma/migrations` — it never generates or resets anything. The migration includes the two manual partial unique indexes, so do **not** use `prisma db push` instead.
- The seed is time-aware: run it on the day you want the demo to look “live” (today's appointments, checked-in patients, today's queue, lab orders awaiting review, etc.). You can re-run it any time against Neon to refresh the demo:
  ```powershell
  $env:DATABASE_URL="postgresql://...direct...@ep-xxxx..."; npm run db:seed
  ```
- Optional: run `npx prisma migrate deploy` again later if you add migrations.

---

## 3. Deploy the app on Vercel

1. Go to <https://vercel.com/new> → **Import Git Repository** → pick the GitHub repo you pushed. (If you don't see it, grant Vercel access to the repository.)
2. **Configure Project** — the defaults are almost right; verify:
   - **Framework Preset:** Next.js
   - **Root Directory:** `./`
   - **Build Command:** leave default (`next build` is overridden by `package.json`'s `build` script: `prisma generate && next build` — Vercel runs the `build` script automatically; if the UI shows an override, set it to `npm run build`).
   - **Install Command:** `npm install`
   - **Output Directory:** default (`.next`)
   - **Node.js Version:** 20.x or 22.x (Project Settings → General → Node.js Version). 22.x is recommended.
3. **Environment Variables** (Project Settings → Environment Variables, or in the import screen). Add for **Production** (and Preview if you like):

   | Name | Value | Notes |
   | --- | --- | --- |
   | `DATABASE_URL` | Neon **pooled** connection string (`...-pooler...`) | If you created the DB through the Vercel Neon integration and it already added `DATABASE_URL`, check that it is the pooled one; otherwise add it yourself. |
   | `APP_URL` | `https://<your-project>.vercel.app` (your final production URL; add your custom domain too if you attach one) | Used for same-origin checks on POST/PATCH/DELETE. |

   Do **not** set `SEED_DEMO_PASSWORD` unless you want a different password for future seeds. No other env vars are required.
4. Click **Deploy**. First build takes ~1–2 minutes. Every later `git push` to `main` redeploys automatically.
5. Open the deployment URL. Landing page → **Sign in** → use any demo account (password `Demo@1234`), e.g. `admin@mediflow.test`.

> If you created the Neon database through Vercel **after** the project existed, make sure the database is linked to the project (Vercel → Storage → your Neon DB → Connect to Project) or that `DATABASE_URL` is set manually. Redeploy after changing env vars (Deployments → … → Redeploy).

---

## 4. Post-deploy verification checklist

Open the live site in a **private/incognito window** (this is also what the assessor will do) and confirm:

- [ ] `https://<project>.vercel.app/` loads (landing page) and `https://<project>.vercel.app/docs` renders Swagger UI with `/api/openapi`.
- [ ] Sign in as `admin@mediflow.test` / `Demo@1234` → `/dashboard` shows numbers, branches and doctors (data came from Neon).
- [ ] Sign in as `reception.uttara@mediflow.test` → `/appointments` lists today → open `/queue` → the **Live** badge turns green and another browser window logged in as different staff updates when you click *Call next patient* / *Check in*.
- [ ] Sign in as `doctor.medicine@mediflow.test` → `/queue` works (call next / complete).
- [ ] Sign in as `path.uttara@mediflow.test` → `/lab`: if the seeded “Awaiting review” order is present, verify & release works; otherwise the worklist still loads.
- [ ] Sign in as `patient@mediflow.test` → `/portal` shows the live queue tracker (if Rahim still has a checked-in appointment today; re-seed with today's date if your seed was done on a previous day) and `/portal/reports` lists reports.
- [ ] All pages work in incognito (no login wall from Vercel — this app has its own auth, do not enable Vercel Deployment Protection for the production URL, or the assessor will be blocked; check Project Settings → Deployment Protection is **Disabled** for Production).
- [ ] Links you will submit: GitHub repo (public), live URL, Google Doc (anyone with the link can view).

---

## 5. How the app behaves on Vercel (good to know)

- **Database connections:** the app uses the pooled Neon URL with Prisma; no connection pooling setup is needed on your side.
- **Real-time (SSE):** the queue stream (`/api/realtime/queue`) and notification signal (`/api/realtime/notifications`) are streaming Route Handlers with `maxDuration = 60`. They send snapshots for ~50 seconds, tell the browser to reconnect after 2 seconds, and the browser's `EventSource` does so automatically — visitors see a continuous live feed. If a stream cannot be established, the UI falls back to short-interval REST polling and shows “Reconnecting…”.
- **Locks and transactions:** Neon supports PostgreSQL advisory locks and interactive transactions; booking, queue hand-off, payments/refunds and lab transitions work on Vercel exactly as locally (integration tests prove the behaviour against PostgreSQL).
- **Functions region:** for lowest latency to Dhaka users choose the function region closest to your Neon region (e.g. Singapore `sin1` / Mumbai `bom1`) in Project Settings → Functions.
- **Cold starts:** the first request after idle may take a second or two (Prisma client + function cold start). Subsequent requests are fast.
- **No cron jobs or background workers** are required.

---

## 6. Re-seeding or resetting the production demo

```powershell
# From your machine, with the DIRECT Neon URL:
$env:DATABASE_URL="postgresql://...direct...@ep-xxxx.<region>.aws.neon.tech/neondb?sslmode=require"
npm run db:seed        # wipes all data and recreates the fictional demo relative to today
```

Run this on the morning of your demo/submission so “today” has live queues and appointments. (All writes go through the direct connection; the Vercel app keeps using the pooled one.)

If you ever need to inspect data: `npx prisma studio` with the same `DATABASE_URL` env var.

---

## 7. Troubleshooting

| Symptom | Fix |
| --- | --- |
| Build fails with “Can't reach database server” or Prisma engine error | You set a wrong `DATABASE_URL` in Vercel. Copy the **pooled** string again (include `?sslmode=require`). The build does not connect to the DB — this error only appears at runtime/API calls if the URL is wrong. |
| Pages load but API calls return 500 `INTERNAL_ERROR` | Check Vercel → Project → **Logs** (Functions). Most common cause: migrations were not applied to Neon → run `npx prisma migrate deploy` against the **direct** URL (step 2). Another cause: `DATABASE_URL` points to a paused/deleted Neon project. |
| Sign-in works, but mutating actions return “Cross-origin request blocked” | `APP_URL` does not match the site's host. Set `APP_URL=https://<your-project>.vercel.app` (and redeploy) or remove it if your host matches the request host. |
| Demo data looks like yesterday / queue is empty | The seed is time-aware. Re-run `npm run db:seed` against Neon (step 6). |
| `/portal` or dashboards show 0 items | The database is empty — seed was not run. Run `npm run db:seed` with the direct URL. |
| A visitor is asked to log in to Vercel before seeing the site | Vercel → Project → Settings → **Deployment Protection**: disable Vercel Authentication / Password Protection for Production (and for the specific deployment if needed). |
| `prisma migrate deploy` says “P3005 database is not empty” or drift | You may have used `db push` or another schema earlier. On a fresh Neon project this won't happen; otherwise create a fresh Neon database/branch and rerun step 2. |
| Embedded local DB stops when closing the terminal | Expected: `npm run db:local` runs the embedded PostgreSQL in the foreground. For deployment Neon replaces it entirely; for local development restart `npm run db:local`. |
| Vercel build shows ESLint warnings about `next lint` | Harmless. Builds skip linting (`eslint.ignoreDuringBuilds`), run `npm run lint` manually if desired. |

---

## 8. Alternative hosting notes

The same repository runs on any Node.js host with PostgreSQL:

- **Build:** `npm install && npm run build` · **Start:** `npm start` (binds `PORT`, default 3000)
- **Env:** `DATABASE_URL`, `APP_URL`
- **Migrations + seed:** `npm run db:deploy` then `npm run db:seed` once
- **Reverse proxy:** if you put Nginx/Cloudflare in front of SSE routes, disable response buffering for `/api/realtime/*` (`proxy_buffering off`) so live queue events arrive instantly.
