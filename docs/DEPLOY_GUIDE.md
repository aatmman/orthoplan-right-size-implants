# How OrthoPlan runs online (free)

You already have the website on Vercel and the server on Render. This guide adds two things:
1. **Supabase as the real database** (proper tables you can open in the Supabase dashboard).
2. **The X-ray → 3D models running on your Mac**, reachable by the live website.

## What goes where

| Part | Where | Cost |
|---|---|---|
| Website (React) | Vercel: https://orthoplan-right-size-implants.vercel.app | free |
| Server (Node API + geometry service) | Render: https://orthoplan-api.onrender.com | free |
| Database (all cases, kits, users, invoices…) + 3D files | Supabase (Postgres + Storage) | free |
| X-ray → 3D models (PyTorch) | **your Mac**, through a free Cloudflare tunnel | free |

How a "Build 3D" click travels: website (Vercel) → server (Render) → Cloudflare tunnel → your Mac → back.

---

## Step 1 — Create the tables in Supabase (5 min, once)

1. Open your project on https://supabase.com/dashboard.
2. Left menu → **SQL Editor** → **New query**.
3. Open the file `supabase/schema.sql` from this project, copy **all** of it, paste it, press **Run**.
   You should see "Success. No rows returned". (Running it again later is safe.)
4. Left menu → **Table Editor**: you now see 14 empty tables (organizations, users, patient_cases, kit_requests, …).
5. Left menu → **Project Settings → API Keys** (or **API**). Copy two things:
   - the **Project URL** (looks like `https://abcd1234.supabase.co`)
   - the **secret key** (`sb_secret_…`) or, on older projects, the **service_role** key.
   Keep the secret key private. It never goes in the website, only on the server and on your Mac.

## Step 2 — Tell Render to use Supabase (3 min)

1. https://dashboard.render.com → service **orthoplan-api** → **Environment**.
2. Make sure these are set:
   - `SUPABASE_URL` = the Project URL
   - `SUPABASE_SERVICE_KEY` = the secret key
   - `JWT_SECRET` = any long random text (keeps people signed in after Render restarts)
   - `FRONTEND_ORIGIN` = `https://orthoplan-right-size-implants.vercel.app`
3. **Delete** these if they exist: `MODEL_SERVICE_URL`, `MODEL_SERVICE_KEY`, `HF_SPACE_URL`, `HF_SPACE_KEY`, `SUPABASE_BUCKET`.
   (The model address now comes from your Mac automatically.)
4. Press **Save changes**. Render restarts the server.
5. First start after this: the server sees Supabase is empty and **uploads all the demo data once**
   (about 12,000 rows, under a minute). Every start after that **loads the data from Supabase**,
   so nothing is lost when Render sleeps or redeploys.
6. Check: open https://orthoplan-api.onrender.com/api/health. Look for
   `"supabase": {"mode": "supabase", "last_error": null, ...}`.
   In Supabase → Table Editor → `kit_requests` you should now see rows.

> If `/api/health` says `"mode": "local"` with an error mentioning "schema", Step 1 was not run. Run it, then
> on Render press **Manual Deploy → Restart service**.

## Step 3 — Put the models online from your Mac (2 min, every time you want Build 3D on the live site)

One-time setup:
1. Install the tunnel tool: `brew install cloudflared` (already done on this Mac).
2. Add the same two values to the `.env` file in the project folder:
   ```
   SUPABASE_URL=https://abcd1234.supabase.co
   SUPABASE_SERVICE_KEY=sb_secret_...
   ```

Each time:
```bash
cd /Users/aatmman/Documents/3d && bash scripts/serve_models_online.sh
```
It prints:
```
[1/3] Starting the model service...
[2/3] Online at https://something-random.trycloudflare.com
[3/3] Published to Supabase. The deployed site can use Build 3D in about 20 s.
```
- Keep that Terminal window open and the **Mac plugged in**. The script keeps the Mac awake.
- The address changes every run. That's fine: the script writes it to Supabase and Render reads it.
- If the tunnel drops, the script reopens it by itself.
- **Ctrl+C** stops it and marks the models offline. The live site then says Build 3D is not available;
  everything else keeps working.
- Check from anywhere: https://orthoplan-api.onrender.com/api/health → `"model_service": {"configured": true, "source": "published by the Mac"}`.

## Step 4 — Before the demo (5 min)

1. On the Mac: `bash scripts/serve_models_online.sh` (Step 3).
2. Wake Render: open https://orthoplan-api.onrender.com/api/health and wait until it answers (up to ~1 min).
3. Open the website, sign in as `surgeon@metro.demo` / `Demo@1234`, open a knee case, press **Build 3D**.

---

## Running everything on the Mac only (no internet needed)

```bash
cd /Users/aatmman/Documents/3d && bash scripts/run_local.sh
```
Opens http://localhost:5176. This uses its own local database file (`data/platform.db`), so it works with no
internet and never mixes with the live site. Only the AI chat needs internet.

To make the local run use the shared Supabase database instead, add `--cloud`:
```bash
cd /Users/aatmman/Documents/3d && bash scripts/run_local.sh --cloud
```
Don't use `--cloud` while people are also using the live site: two servers writing at once can overwrite each
other's newest changes.

`run_local.sh` and `serve_models_online.sh` can run at the same time: they share one model service.

## Checking that everything works

```bash
cd /Users/aatmman/Documents/3d && node scripts/smoke_test.mjs http://127.0.0.1:4100
```
Runs 332 checks against every API route for all four roles (logins, kits from request to invoice, patient
cases, Build 3D, permissions, bad input). It cleans up what it creates. Last result: 332 passed, 0 failed.

## How the database works (for the judges)

- Supabase Postgres holds the data in normal tables (`supabase/schema.sql`). Row Level Security is on with no
  policies, so the public key can read nothing; only the server's secret key can.
- The server keeps a fast working copy in SQLite. After every change it writes only the changed rows to
  Supabase (within ~2 s), and deletes removed rows. On start it rebuilds the working copy from Supabase.
- 3D files built from X-rays are stored in the private Supabase Storage bucket `case-files`.
- All organisations, people, prices and usage in the demo are **synthetic**.
