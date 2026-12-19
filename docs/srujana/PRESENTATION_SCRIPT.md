# OrthoPlan · Srujana 2026 · Presentation script

**Total speaking time: about 8½ minutes** (about 8 without the *(optional)* lines) at a calm pace.
If the time limit is shorter, cut the lines marked *(optional)*.

| Slides | Speaker | Topic | Time |
|---|---|---|---|
| 1–7 | **Aatmman** | Team, problem, solution, flow, how the 3D works, the models, our knee model | ~4 min 15 s |
| 8 | **Anjali** | The workstation (what the surgeon sees) | ~1 min 10 s |
| 9 | **Vinit** | Tech stack and architecture | ~1 min 15 s |
| 10 | **Jijau** | Impact and feasibility | ~1 min |
| 11–12 | **Pushkar** | Whole supply chain, prototype, thank you | ~1 min 20 s |

**Four rules for everyone**
1. **Look at the judges, not the slide.** Point at the slide only when the script says *[point]*.
2. **Say numbers slowly.** Pause half a second after a big number. Numbers win the judges.
3. **Hand over by name.** The last line of each part hands over to the next person. It sounds rehearsed and confident.
4. **Never claim more than we have.** Our accuracy is measured on simulated X-rays made from CT. Real-film accuracy is not measured yet. If asked, say so calmly: judges trust teams that know their limits.

---

## Aatmman · Slides 1 to 7

### Slide 1 · OrthoPlan (20 s)

> Good morning. We are team OrthoPlan: Vinit, Anjali, Jijau, Pushkar and I'm Aatmman.
>
> Our idea in one line: **we turn two everyday X-rays into a 3D bone, try real Orthovasive implants on it, and send the hospital a kit of three sizes instead of a tray of thirty.**
>
> *[point at the X-rays and the 3D femur]* These two films, a front and a side X-ray, became this 3D femur.

### Slide 2 · The problem (35 s)

> Every patient is different, but implant planning is not. Three problems.
>
> **One: no personalisation.** The right size is often confirmed only in theatre, by trial. So a tray of 15 to 30 sizes travels to every surgery, and only 2 or 3 are used. *[pause]* **Up to 93% comes back unused.**
>
> **Two: 3D planning needs CT or MRI**, which many district hospitals don't have. CT also costs more and adds radiation.
>
> **Three: waste on every trip.** Unused implants are shipped back and re-sterilised. One full knee tray is worth about **₹6.4 lakh.**

### Slide 3 · Our solution (35 s)

> Our answer: a personal 3D plan from the X-ray every hospital already has.
>
> Almost every patient already gets a front and a side X-ray. **OrthoPlan uses deep learning to turn that pair into a 3D model of the patient's own femur, pelvis or knee.** No CT, no MRI.
>
> The surgeon tries real Orthovasive implants on that bone. The software picks the size and lines it up by surgical rules. Then we send **the predicted size plus one either side**, each with a QR code.
>
> *[point at the three cards]* No extra scan. Fits this patient. **3 sizes, not 30.**

### Slide 4 · The flow (30 s)

> *[point along the row]* The full journey. The teal steps use AI. It reads the history and flags risks, like diabetes. It checks the X-rays: hip or knee, front or side. It builds the 3D bone in **5 to 40 seconds.** Then the implant fit, the kit and a surgery plan, and QR tracking.
>
> *[point at the loop]* This loop is the learning part: what was really used makes the next kit smaller and feeds the manufacturer's forecast. **One platform, four portals.**

### Slide 5 · How two X-rays become 3D (35 s)

> An X-ray is a shadow. *[pause]* **With two shadows at 90 degrees, a 3D neural network learns which bone shape makes both.** It learned this from CT scans, where the true bone is known.
>
> *[point at the pipeline]* Our **film cleaner** removes text and haze. Then **four networks vote, voxel by voxel: bone or not.** Out comes a 3D bone and an STL file.
>
> *[point at the chart]* The cleaner takes accuracy from **41.7% on raw films to 92.2%.**
>
> And we never build from one X-ray: one view loses depth.

### Slide 6 · What we built on (30 s)

> Our base model is **published research: NAAMII's xrayto3D benchmark, NeurIPS 2023**, open source. We re-ran their tests and built a **4-model ensemble**: femur **93% Dice**, pelvis 86%.
>
> *[point at the orange rows]* Everything in orange **we trained ourselves**: the knee model, the film cleaner, and the film check, which recognises hip or knee with **100%** accuracy and front or side with **98%**.
>
> *(optional)* Dice is how much the predicted bone overlaps the true bone. 100% is perfect.

### Slide 7 · Our knee model (40 s)

> The part we are proudest of. **We could not find any public model that rebuilds a knee from two X-rays, so we built one.**
>
> We took **30 knee CT scans**, made front and side X-rays from each with our own code, and trained a network that labels femur, tibia and kneecap. We started from NAAMII's femur weights and trained on knees: **3.6 hours, on a laptop.**
>
> *[point at the chart]* On 11 unseen knees: kneecap **0.84**, femur **0.79**, tibia **0.70.** Lower than the femur, because we had 21 training people, not 400.
>
> *[pause]* But **all 11 knees were sized within one size**, which is exactly the margin our kit carries.
>
> Now Anjali will show you what the surgeon sees.

---

## Anjali · Slide 8 · The workstation (1 min 10 s)

> Thank you, Aatmman.
>
> This is a **full 3D templating workstation that runs in the browser.** These are real screenshots from our app.
>
> *[point at hip]* On the left, the hip. The femur was rebuilt from real front and side films, and the SIGNATURE stem size 5 fills the canal at 98%.
>
> *[point at pelvis]* In the middle, the pelvis with a size-50 cup, set at the textbook angles of 40 and 15 degrees, with two screws.
>
> *[point at knee]* On the right, the knee with OURO femur, tibial tray and insert, all sized from the 3D bone.
>
> *[point at the bottom row]* Four tools make it easy:
> - **Auto-align** places the implant using textbook surgical rules, in one click.
> - The **fit map** shows how much bone is left around the stem or cup.
> - The **surgery plan** gives cut heights, screws and risks, with an AI briefing.
> - The **patient report** gives the numbers and the 3D file, a starting point even for custom implants.
>
> Every implant size comes from Orthovasive's published size tables. **The surgeon always reviews and approves.**
>
> Now Vinit will show how it all fits together.

**Key words to remember:** browser, real Orthovasive sizes, auto-align, fit map, surgeon approves.

---

## Vinit · Slide 9 · Tech stack and architecture (1 min 15 s)

> Thank you, Anjali. Here is how the pieces fit together.
>
> *[point at the top]* **The website** is React with TypeScript, built with Vite and styled with Tailwind. The 3D viewer uses **three.js**, and the demand map uses Leaflet. It is hosted on **Vercel**.
>
> *[point at the middle]* **The backend** is Node.js with Express, running on **Render**. It handles logins, patient cases, kits, QR tracking, invoices and the demand forecast. The data lives in **Supabase Postgres**, with X-ray files in Supabase Storage.
>
> *[point at the Python boxes]* Two Python services do the heavy work:
> - a **geometry service** in FastAPI that measures the bone and fits the implant, and
> - the **model service** in FastAPI with **PyTorch and MONAI**, which turns two X-rays into a 3D bone.
>
> *[point at the AI box]* **The AI assistant** uses **Groq running Llama 3.3 70B**, with **Gemini 2.5 Flash** and Google's medical model **MedGemma** as options, behind guardrails. If no AI is reachable, it falls back to fixed safe answers.
>
> *(optional)* Passwords are hashed with scrypt and logins use signed JWT tokens.
>
> **Everything runs on free tiers**, so running cost is almost zero.
>
> Now Jijau will show what this means in rupees and time.

**Key words to remember:** React + three.js on Vercel, Node/Express on Render, Supabase Postgres, Python FastAPI + PyTorch + MONAI, Groq / Gemini / MedGemma, free tiers.

---

## Jijau · Slide 10 · Impact and feasibility (1 min)

> Thank you, Vinit.
>
> *[point at the four numbers]* Four numbers.
> - **Cost: 61% less** knee implant value on the road for every case.
> - **Logistics: 9 hip stems become 3.**
> - **Manpower: 6 to 9 fewer implants** to re-sterilise for every case.
> - **Time: 5 to 40 seconds** to build the 3D bone on a laptop.
>
> *[point at the chart]* These are official NPPA ceiling prices. A full OURO knee tray is worth **₹6.39 lakh.** A plus-or-minus-one kit is **₹2.52 lakh.**
>
> *[point at the feasibility list]* And it is feasible today.
> - **Technical:** it runs on a normal laptop.
> - **Data:** it uses the two X-rays hospitals already take. No new scanner.
> - **Cost:** open-source models and free cloud tiers.
> - **Deployment:** the website and backend are already live.
> - **Adoption:** it fits today's workflow. The surgeon reviews and approves every plan.
>
> Now Pushkar will show who else benefits.

**Key numbers to remember:** 61%, 9 → 3, 6 to 9, 5 to 40 seconds, ₹6.39 lakh → ₹2.52 lakh.

---

## Pushkar · Slides 11 and 12 · Whole supply chain and close (1 min 20 s)

### Slide 11 (40 s)

> Thank you, Jijau. OrthoPlan is built for the whole supply chain, not just the operating theatre.
>
> - **Smaller hospitals** get 3D planning with just an X-ray machine. No CT or MRI.
> - **Hospitals** get smaller kits, fewer sterilisation cycles, and a full implant record for every patient.
> - **Distributors** pack small kits, track every unit by QR, and can trace a lot in seconds during a recall.
> - **Manufacturers** see which sizes each region uses. *[point at the map and heat map]* This map and heat map come from our manufacturer portal. They get a **3-month forecast and a build plan**: what to make, when, and how many.
> - And for the future, the patient's 3D bone can be the starting point for a **custom implant.**
>
> *(optional)* The hospitals on this map are demo data, clearly labelled as synthetic.

### Slide 12 (20 s)

> *[point at the screenshots]* This is our working prototype. It is live right now: scan the QR code and try it.
>
> To sum up: **two X-rays in, a personal 3D plan out, and three implants instead of thirty.**
>
> It is a decision-support prototype, not for clinical use yet. Our next step is testing on real hospital films with one hospital and one distributor.
>
> **Thank you. We are happy to take your questions.**

**Key words to remember:** smaller hospitals, QR tracking, recall in seconds, forecast and build plan, custom implants (future).

---

## If a judge asks (who answers what)

**Aatmman (ML and overall)**
- *"How accurate is it on real X-rays?"* → "We measured accuracy on simulated X-rays made from CT, where the true bone is known: 93% Dice for the femur. On real films we don't have the matching CT yet, so we haven't measured it. That is our next step with a hospital."
- *"Why not just use CT?"* → "Many hospitals outside big cities don't have CT, it costs more and adds radiation. Almost every patient already gets the two X-rays."
- *"Did you train the models?"* → "The femur and pelvis models come from NAAMII's NeurIPS 2023 work; we re-tested them and built the ensemble. We trained the knee model, the film cleaner and the film check ourselves."
- *"Why is the knee lower?"* → "We had 21 training people, the femur model had around 400. More knee CTs is our next improvement. Even now, all 11 test knees were sized within one size."
- *"Can it work from one X-ray?"* → "No. One X-ray loses depth. We always need front and side."

**Anjali (the app)**
- *"Does the surgeon have to trust the AI?"* → "No. The AI suggests; the surgeon can move the implant, change the size and must approve the plan."
- *"Where do the implant sizes come from?"* → "Orthovasive's published size tables."

**Vinit (tech)**
- *"Where do the models run?"* → "On a normal laptop. The model service is Python with PyTorch and MONAI; the live website calls it over a secure link."
- *"Is patient data safe?"* → "Logins use hashed passwords and signed tokens, each hospital sees only its own cases, and the database rules block direct public access. For real use we would add hospital-grade compliance."

**Jijau (impact)**
- *"Where does ₹6.4 lakh come from?"* → "NPPA ceiling prices: 8 femoral sizes and 7 tibial trays for the OURO knee."
- *"What if the size is wrong?"* → "The kit carries one size above and below. All 11 test knees fell inside that margin."

**Pushkar (supply chain)**
- *"How does the forecast work?"* → "Holt smoothing on past monthly usage per size and region, and it checks itself on months it did not see."
- *"Is the hospital data real?"* → "No, the hospitals and usage are synthetic demo data, labelled as such. The method works the same with real data."

---

## Practice plan (30 minutes before the event)
1. Each person reads their part **out loud three times** with a timer.
2. One full run-through together, with handovers. Aim for **8 to 8½ minutes.**
3. Each person memorises only **their first line, their key numbers and their handover line.** The rest can be in your own words.
