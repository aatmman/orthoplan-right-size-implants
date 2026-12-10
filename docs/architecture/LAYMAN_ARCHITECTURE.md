# OrthoPlan — Plain-English Architecture Guide (For Non-Technical Readers)

**What is OrthoPlan?**
OrthoPlan is a pre-surgery planning tool for hip replacement. Before a surgeon enters the operating room, OrthoPlan looks at a 3D model of the patient's thigh bone (femur), tests which metal implant size fits best, and tells the hospital supply team the exact small set of implant sizes to prepare—instead of shipping a heavy 30-size tray every time.

---

## 1. The Big Picture (How the Parts Work Together)

Think of OrthoPlan like a modern hospital clinic with four rooms:

```mermaid
flowchart LR
  USER["1. Surgeon or Supply Manager<br/>Uses the web app in Chrome/Edge"]
  DESK["2. Front Desk (Node.js Server)<br/>Receives uploads, saves records, prints QR tags"]
  LAB["3. 3D Math Lab (Python Engine)<br/>Measures the bone, builds 3D implant parts, checks fit"]
  CABINET["4. Filing Cabinet (SQLite Database)<br/>Stores saved surgical plans & tray scan history"]
  AI["5. Optional AI Advisor<br/>MedGemma / Groq / Gemini (only if API keys are added)"]

  USER -->|"Clicks, uploads 3D bone, moves sliders"| DESK
  DESK -->|"Asks for 3D bone & fit math"| LAB
  DESK -->|"Saves approved plans & QR events"| CABINET
  DESK -.->|"Optional: asks clinical questions"| AI
```

### What each room does in plain English:
1. **The Web App (What you see on screen)**: Runs in any web browser. It shows the 3D bone and implant, lets the surgeon rotate or "explode" the implant into its 3 pieces (ball head, angled neck, and stem), and displays warning banners if an implant is too tight or too loose.
2. **The Front Desk (`backend/src/server.js`)**: Acts as the coordinator. When you upload a 3D bone file or click **Save**, it checks the request, stores the record, creates sterile tray QR codes, and talks to the 3D Math Lab.
3. **The 3D Math Lab (`core/`)**: Does the heavy geometry work—measuring the patient's bone (head size, neck angle, inner canal width), checking how close the metal stem comes to the outer bone wall, and calculating the smallest implant kit that covers 95%+ of a hospital's past surgeries.
4. **The Filing Cabinet (`data/tracking.db`)**: Remembers every saved pre-op plan and every implant barcode scan (`issued`, `used`, or `returned`).
5. **The Optional AI Advisor (`OrthoCopilot`)**: If the hospital connects an AI key (Google MedGemma, Groq, or Gemini), OrthoCopilot can answer questions using the live numbers on screen. If no key is connected, it still works using built-in engineering rules.

---

## 2. What Happens Step-by-Step When You Use OrthoPlan

1. **Step 1 — Load a Case (Case & Imaging)**
   - You either pick a ready-made demo patient or drag-and-drop a 3D bone file (`.stl`).
   - *Safety rule*: OrthoPlan explicitly reminds users that true 3D bone models require **two X-ray angles (Front + Side)** or a **CT/MRI scan**—never a single flat X-ray.

2. **Step 2 — Test the Fit in 3D (3D Pre-Op Simulator)**
   - The system places the recommended stem inside the 3D bone.
   - You can slide the **Exploded View** bar to pull apart the **Head**, **Neck**, **Stem**, and **Bone** to see how they connect, turn on the **Clearance Heatmap** (Green = safe fit, Amber = tight, Red = risk of touching the outer bone wall), or slice the bone open with the **Cross-Section** slider.

3. **Step 3 — Compare Sizes (Sizing & Morphometry)**
   - OrthoPlan recommends one primary size (for example, **Size 15**) plus one size smaller and one size larger (`S14 · S15 · S16`) as a surgical safety net.
   - Charts show how closely the implant matches the patient's own bone measurements.

4. **Step 4 — Optimize the Hospital Tray (Kits & Traceability)**
   - Instead of sterilising and transporting all **30 sizes** for every operation, OrthoPlan calculates the compact tray (for example, **8 sizes**, a **73% reduction**) needed for that specific hospital.
   - It generates a **QR code** for the sterile tray and lets staff log which size was actually used in surgery—feeding real-world usage back into future recommendations.
   - Finally, you can print a **1-page Pre-Op Summary Report** as a PDF.

---

## 3. Why It Never Crashes During a Demo (Offline Backup Mode)

Normally, the browser talks to the **Front Desk (Node.js)** and **3D Math Lab (Python)**.
However, if you open OrthoPlan on **GitHub Pages** (or without starting any backend servers), the web app detects that the servers are off within 1.2 seconds and automatically switches to **Static Demo Mode**. In that mode, a built-in calculator inside the browser (`localCompute.ts`) performs the 3D measurements, stem simulation, and kit math locally—so every button and 3D view still works.

---

## 4. Built-In Safety & Transparency Rules

- **Not for clinical diagnosis**: Clearly labeled on every screen and printed report as a *decision-support prototype*.
- **Honest demo data**: All sample patient bones, hospital histories, and implant catalogs are explicitly marked **synthetic / demo-grade**.
- **Privacy by design**: Any optional AI keys stay on the server (`.env`), never inside the browser.
