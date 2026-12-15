# How to put OrthoPlan online (free)

This puts the whole app on the internet for free. It takes about 30–45 minutes the first time.

## What goes where

| Part | Free service | What it does |
|---|---|---|
| Website (what people see) | **Vercel** | Shows the pages |
| Server (logins, cases, AI, sizing) | **Render** | Runs the Node server and the Python sizing service together in one box |
| Saved data | **Supabase** | Keeps a copy of the database, so nothing is lost when Render restarts |
| AI assistant | **Groq** (main), **Google AI Studio** (backup) | Reads patient histories, answers questions |

You need: your GitHub account (the code is already at `github.com/aatmman/orthoplan-right-size-implants`) and an email address.

**Never paste keys into the code or into chats.** Only put them in the "Environment" boxes on Render.

---

## Step 1 — Put the latest code on GitHub

On your Mac, in Terminal:

```bash
cd /Users/aatmman/Documents/3d
git add -A
git commit -m "Patient cases, knee and pelvis planning, demand map, deployment files"
git push origin main
```

(Or ask Claude to do this for you.)

---

## Step 2 — Supabase (keeps your data safe)

1. Go to **supabase.com** → **Start your project** → sign in with GitHub.
2. Click **New project**. Name: `orthoplan`. Make up a database password (save it somewhere). Region: **Mumbai** (or nearest). Click **Create**. Wait about 2 minutes.
3. In the left menu click **Storage** → **New bucket**.
   - Name: `orthoplan-db`
   - Leave **Public bucket OFF** (private).
   - Click **Create**.
4. In the left menu click **Project Settings** (gear) → **API**. Copy two things into a note:
   - **Project URL** (looks like `https://abcd.supabase.co`)
   - **service_role** key (click **Reveal**). This key is secret — treat it like a password.

---

## Step 3 — Groq (free AI)

1. Go to **console.groq.com** → sign in.
2. Click **API Keys** → **Create API Key** → name it `orthoplan` → copy the key into your note.

Optional backup AI: go to **aistudio.google.com** → **Get API key** → **Create API key** → copy it.
(Google's free tier may use what you send to improve its products. The app removes names and phone numbers first, but still don't put real patient names in histories.)

---

## Step 4 — Render (the server)

1. Go to **render.com** → **Get Started** → sign in with GitHub.
2. Click **New +** → **Blueprint**.
3. Pick the repository **orthoplan-right-size-implants**. Render finds the file `render.yaml` and shows one service called **orthoplan-api**.
4. It asks you to fill in some values:
   - `FRONTEND_ORIGIN` — leave empty for now (you fill it in Step 6).
   - `SUPABASE_URL` — the Project URL from Step 2.
   - `SUPABASE_SERVICE_KEY` — the service_role key from Step 2.
   - `GROQ_API_KEY` — from Step 3.
   - `GEMINI_API_KEY` — from Step 3 (or leave empty).
   - `HF_TOKEN` — leave empty unless you have a Hugging Face token.
   - `DEMO_PASSWORD` — a new password for the demo accounts (at least 8 characters). If empty, it is `Demo@1234`.
5. Click **Apply**. The first build takes about 5–10 minutes.
6. When it says **Live**, copy the address at the top, like `https://orthoplan-api.onrender.com`.
7. Check it works: open `https://orthoplan-api.onrender.com/api/health` in your browser. You should see text starting with `{"gateway":"ok"`.

**Good to know:** the free Render server goes to sleep after 15 minutes with no visitors. The first visit after that takes about 1 minute to wake up. Before a demo, open the health address once to wake it.

---

## Step 5 — Vercel (the website)

1. On your Mac, open the file `frontend/vercel.json`. Replace `YOUR-RENDER-APP.onrender.com` with your Render address from Step 4 (without `https://` twice). Example:

   ```json
   { "source": "/api/:path*", "destination": "https://orthoplan-api.onrender.com/api/:path*" }
   ```

   Save, then commit and push:

   ```bash
   cd /Users/aatmman/Documents/3d
   git add frontend/vercel.json
   git commit -m "Point Vercel to the Render server"
   git push origin main
   ```

2. Go to **vercel.com** → sign in with GitHub → **Add New…** → **Project**.
3. Pick **orthoplan-right-size-implants** → **Import**.
4. **Root Directory**: click **Edit** and choose **frontend**. (Important.)
5. Framework should show **Vite**. Leave the rest. Click **Deploy**. Wait about 2 minutes.
6. Copy your website address, like `https://orthoplan-xyz.vercel.app`.

---

## Step 6 — Connect the two

1. Back on **Render** → your service → **Environment**.
2. Set `FRONTEND_ORIGIN` to your Vercel address from Step 5 (for example `https://orthoplan-xyz.vercel.app`). Click **Save changes**. Render restarts by itself.

---

## Step 7 — Try it

1. Open your Vercel address.
2. Click to sign in. Demo accounts (password = your `DEMO_PASSWORD`, or `Demo@1234`):
   - Surgeon: `surgeon@metro.demo`
   - Hospital OT manager: `ot@metro.demo`
   - Distributor: `ops@westernortho.demo`
   - Manufacturer: `quality@meridian.demo`
3. As the surgeon: **Patients** → **New patient case** → **Use a sample history** → **Analyse with AI** → continue to the 3D plan.
4. As the manufacturer: **Demand & build plan** → the map.

If something fails, open Render → your service → **Logs** and look at the last red lines.

---

## How data is kept safe

- The server keeps its database in a file. Render's free disk is wiped when it restarts.
- So after every change, the server uploads a copy of the database to your private Supabase bucket (at most every 10 seconds).
- When it starts again, it downloads that copy first. Nothing is lost.
- To start fresh with clean demo data: in Supabase → Storage → `orthoplan-db`, delete the two files, then restart the Render service.

---

## What is NOT online yet

- **Building 3D from newly uploaded X-rays.** The X-ray→3D models need PyTorch and more memory than the free Render server has. The app shows our precomputed demo reconstructions (clearly labelled). To build 3D from uploaded X-rays, set up the model server: see **MODEL_SERVER_GUIDE.md** (Oracle Cloud free VM).
- **Firebase** is not needed for this setup.

---

## Updating the site later

Just push to GitHub:

```bash
cd /Users/aatmman/Documents/3d
git add -A
git commit -m "Describe the change"
git push origin main
```

Vercel and Render both rebuild automatically within a few minutes.
