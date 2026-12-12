# Put the X-ray → 3D models online (Hugging Face Space)

This puts our femur, pelvis and knee models on a free Hugging Face server, and connects your live app to it.
After this, a surgeon can press **Build 3D** on a patient case and get that patient's own 3D bone.

Time: about 30 minutes (most of it is waiting for uploads and the first build).

You do every login yourself. Never paste a token into a chat or into a file in the project.

---

## What you need

- A free Hugging Face account: https://huggingface.co/join
- This Mac, with the project at `/Users/aatmman/Documents/3d`
- About 400 MB of upload

---

## Step 1 — Make the Space folder

In Terminal:

```bash
cd /Users/aatmman/Documents/3d
.venv-ml/bin/python deploy/hf-space/build_space.py
```

It prints `built .../dist/hf-space (320 MB)`. That folder is everything the server needs (code + model files).
It is not saved in GitHub (too big), so run this again whenever the models or `deploy/hf-space/app.py` change.

## Step 2 — Create the Space on the website

1. Go to https://huggingface.co/new-space
2. **Space name:** `orthoplan-xray3d`
3. **License:** `gpl-3.0`
4. **SDK:** choose **Docker** → **Blank**
5. **Hardware:** **CPU basic · free**
6. **Visibility:** **Public** is simplest. (Private also works, see Step 6.)
7. Click **Create Space**.

## Step 3 — Add the secret key

The key stops strangers from using your server.

1. Make a long random text. In Terminal:
   ```bash
   openssl rand -hex 24
   ```
   Copy what it prints. Keep it somewhere safe (a password manager). Don't put it in the project.
2. On your Space page: **Settings** → **Variables and secrets** → **New secret**
   - Name: `SPACE_API_KEY`
   - Value: the text you copied
3. Save.

## Step 4 — Log in to Hugging Face on this Mac

1. On the website: your picture → **Settings** → **Access Tokens** → **Create new token** → type **Write** → create, copy it.
2. In Terminal:
   ```bash
   pip3 install -U huggingface_hub
   ```
   ```bash
   huggingface-cli login
   ```
   Paste the token when it asks (it is hidden while you paste). Say **n** to "add as git credential" if unsure.

## Step 5 — Upload the folder

Replace `YOUR-NAME` with your Hugging Face username:

```bash
cd /Users/aatmman/Documents/3d
huggingface-cli upload YOUR-NAME/orthoplan-xray3d dist/hf-space . --repo-type=space
```

The upload takes a few minutes. Then the Space starts building by itself (**Building** at the top of the Space page).
The first build takes about 10–15 minutes (it installs PyTorch). When it says **Running**, open:

`https://YOUR-NAME-orthoplan-xray3d.hf.space/health`

You should see `"status":"ok"` and `"kinds":["femur","pelvis","knee"]`.

If it says **Runtime error**, click **Logs** on the Space page and send me the last lines.

## Step 6 — Connect your backend on Render

1. Render dashboard → **orthoplan-api** → **Environment**.
2. Add:
   - `HF_SPACE_URL` = `https://YOUR-NAME-orthoplan-xray3d.hf.space` (no `/` at the end)
   - `HF_SPACE_KEY` = the same text you put in `SPACE_API_KEY`
   - Only if the Space is **private**: `HF_SPACE_TOKEN` = a Hugging Face **Read** token
3. **Save changes.** Render restarts by itself (1–2 minutes).

## Step 7 — Try it

1. Open https://orthoplan-right-size-implants.vercel.app and sign in as the surgeon (`surgeon@metro.demo`).
2. Open a patient case → **X-rays**. Add a front and a side X-ray.
3. Under **Build 3D from these two films**, click the points it asks for:
   - **Hip:** centre then edge of each femoral head on the front film, then the head on the side film.
   - **Knee:** the two condyle edges, then the joint centre on the front film, then the joint centre on the side film.
4. Press **Build 3D**. Wait 1–3 minutes (longer if the Space was asleep).
5. Press **Continue with this patient's 3D**. The 3D view now says "Built from this patient's front + side X-rays".

---

## Good to know

- **Two X-rays always.** 3D cannot be made from one X-ray. The app will not let you try.
- **Sleeping:** the free Space sleeps after 48 hours with no use. The first request then takes about 1–2 minutes. Open the `/health` link before a demo.
- **One at a time:** the free server builds one case at a time. A second surgeon waits.
- **Speed on the free server (2 CPUs):** roughly femur 30 s, pelvis 60–90 s, knee 5 s. On this Mac it was 11 s, 28 s and 1 s.
- **Scale:** if you know the film's pixel spacing (mm per pixel of the image you uploaded), enter it under "Pixel spacing". Without it, size comes from an average head size (hip) or average condyle width (knee).
- **Warnings:** if a result is outside normal adult sizes (for example head over 58 mm), the planner shows a red "3D check" warning. Use films centred on the hip, and check the marks.
- **Accuracy:** our scores come from simulated films made from CT scans. Real films will be less accurate, and we cannot measure by how much without a matching CT.
- **Licences:** the network code is NAAMII's (GPL-3.0). The knee model was trained on VSD data, so it is for non-commercial use only.
- **3D files are stored in the backend database.** Until we move to Supabase tables, a Render restart can lose cases made since the last backup.

**Approximate, demo-grade. Decision-support prototype, not for clinical use.**
