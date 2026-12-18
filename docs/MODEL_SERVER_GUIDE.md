> **Not used now.** The models run on the Mac instead (see DEPLOY_GUIDE.md, Step 3). This Oracle guide is kept for later.

# Put the X-ray → 3D models online (Oracle Cloud free server)

This puts our femur, pelvis and knee models on your free Oracle Cloud server and connects the live app to it.
After this, a surgeon can press **Build 3D** on a patient case and get that patient's own 3D bone.

Time: about 30–40 minutes. You only do this once.

What runs on the server: our model service (in Docker) and **Caddy**, which gets a free HTTPS certificate by itself.
The address will look like `https://140-238-1-2.sslip.io` (your IP with dashes). No domain to buy.

---

## Step 1 — Create the server (on cloud.oracle.com)

1. Menu (☰) → **Compute** → **Instances** → **Create instance**.
2. **Name:** `orthoplan-models`
3. **Image and shape** → **Edit**:
   - **Change image** → **Canonical Ubuntu** → **22.04** (or 24.04) → Select.
   - **Change shape** → **Ampere** → tick **VM.Standard.A1.Flex** → set **OCPUs = 4**, **Memory = 24 GB** → Select.
     (If it complains about limits, use **2 OCPUs / 12 GB**. That is still enough.)
4. **Networking:** keep "Create new virtual cloud network" and "Create new public subnet".
   Make sure **Assign a public IPv4 address** is **Yes**.
5. **Add SSH keys:** choose **Generate a key pair for me** → click **Download private key**.
   Keep this file safe. It is the only way into the server.
6. **Boot volume:** leave as it is.
7. Click **Create**. Wait until it says **Running** (1–3 minutes).
8. On the instance page, copy the **Public IP address** (for example `140.238.1.2`).

**"Out of capacity" error?** Free Ampere servers are sometimes full in Mumbai. Try again later, or change the
**Availability domain** (in the Placement section) and create again.

## Step 2 — Open the web ports (80 and 443)

1. On the instance page, under **Primary VNIC**, click the **Subnet** link.
2. Click **Security** (or **Security Lists**) → **Default Security List for …**.
3. **Add Ingress Rules**:
   - Source CIDR: `0.0.0.0/0`
   - IP Protocol: `TCP`
   - Destination Port Range: `80,443`
4. Click **Add Ingress Rules**.

(The setup script also opens these ports inside Ubuntu. Oracle blocks them in both places.)

## Step 3 — Prepare the key on your Mac

In Terminal (change the file name if yours is different):

```bash
mkdir -p ~/.ssh && mv ~/Downloads/ssh-key-*.key ~/.ssh/orthoplan.key && chmod 400 ~/.ssh/orthoplan.key
```

Check you can log in. Replace `YOUR_IP` with the Public IP from Step 1. Type `yes` if it asks about the fingerprint:

```bash
ssh -i ~/.ssh/orthoplan.key ubuntu@YOUR_IP "echo connected"
```

It should print `connected`.

## Step 4 — Copy the models to the server

1. Build the folder (code + model files, about 320 MB):
   ```bash
   cd /Users/aatmman/Documents/3d && .venv-ml/bin/python deploy/model-service/build_bundle.py
   ```
2. Copy it (takes a few minutes):
   ```bash
   rsync -az --progress -e "ssh -i ~/.ssh/orthoplan.key" /Users/aatmman/Documents/3d/dist/model-service/ ubuntu@YOUR_IP:model-service/
   ```

## Step 5 — Start it on the server

1. Log in:
   ```bash
   ssh -i ~/.ssh/orthoplan.key ubuntu@YOUR_IP
   ```
2. Run the setup (first time: 10–20 minutes, it installs Docker and PyTorch):
   ```bash
   cd model-service && bash setup_server.sh
   ```
3. At the end it prints:
   ```
   READY. Put these two values on Render ...
      MODEL_SERVICE_URL = https://140-238-1-2.sslip.io
   ```
4. Show the secret key and copy the text after `=`:
   ```bash
   grep SPACE_API_KEY .env
   ```
   Keep it private: anyone with it can use your server. Don't paste it in chats or in the project.
5. Type `exit` to leave the server.

Check in your browser: `https://YOUR-IP-WITH-DASHES.sslip.io/health` should show `"status":"ok"`.

## Step 6 — Connect the live app (Render)

The new backend code must be on Render first (push it to GitHub `main`; Render rebuilds by itself).

1. Render dashboard → **orthoplan-api** → **Environment**.
2. Add:
   - `MODEL_SERVICE_URL` = the address from Step 5 (no `/` at the end)
   - `MODEL_SERVICE_KEY` = the secret key from Step 5
3. **Save changes**. Render restarts (1–2 minutes).

## Step 7 — Try it

1. Open https://orthoplan-right-size-implants.vercel.app and sign in as the surgeon (`surgeon@metro.demo`).
2. Open a patient case → **X-rays**. Add a front and a side X-ray.
3. Under **Build 3D from these two films**, click the points it asks for:
   - **Hip:** centre then edge of each femoral head on the front film, then the head on the side film.
   - **Knee:** the two condyle edges, then the joint centre on the front film, then the joint centre on the side film.
4. Press **Build 3D**. A knee takes about 10 seconds, a hip about 1 minute.
5. Press **Continue with this patient's 3D**. The 3D view now says "Built from this patient's front + side X-rays".

---

## Later: update the models or the service

On your Mac, run Step 4 again (build + copy), then:

```bash
ssh -i ~/.ssh/orthoplan.key ubuntu@YOUR_IP "cd model-service && bash setup_server.sh"
```

It keeps the same secret key and address.

## If something goes wrong

- **See what the service says:**
  ```bash
  ssh -i ~/.ssh/orthoplan.key ubuntu@YOUR_IP "cd model-service && sudo docker compose logs --tail 60"
  ```
- **`/health` doesn't open:** check Step 2 (ports 80 and 443), then run `bash setup_server.sh` again.
- **The app says "Could not reach the 3D service":** check `MODEL_SERVICE_URL` on Render has `https://` and no `/` at the end.
- **The app says "Wrong or missing API key":** `MODEL_SERVICE_KEY` on Render must match `SPACE_API_KEY` in the server's `.env`.
- **Oracle stopped the server:** Oracle can reclaim free servers that sit almost unused for 7 days. Open
  `/health` now and then, or upgrade the account to "Pay As You Go" (free resources stay free).

## Good to know

- **Two X-rays always.** 3D cannot be made from one X-ray. The app will not let you try.
- **One case at a time.** A second request waits for the first to finish.
- **Scale:** if you know the film's pixel spacing (mm per pixel of the uploaded image), enter it under "Pixel spacing".
  Without it, size comes from an average head size (hip) or condyle width (knee).
- **Warnings:** if a result is outside normal adult sizes (for example a head over 58 mm), the planner shows a red
  "3D check" warning. Use films centred on the hip and check the marks.
- **Accuracy:** our scores come from simulated films made from CT scans. Real films will be less accurate, and we
  cannot measure by how much without a matching CT.
- **Licences:** network code from NAAMII (GPL-3.0). The knee model was trained on VSD data: non-commercial use only.
- **3D files are stored in the backend database.** Until the database moves to Supabase tables, a Render restart can
  lose cases made since the last backup.

**Approximate, demo-grade. Decision-support prototype, not for clinical use.**
