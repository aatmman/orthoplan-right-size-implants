# Right-Size Implant Kits — who uses it, what hurts, what we build

Problem statement (Idea 2): implants ship in sets of 15–30 sizes, a surgery uses 2–3; the rest travel back,
tie up capital, add transport, and get re-sterilised. We predict sizes from the pre-op X-ray, combine with each
hospital's history, ship a smaller kit with a safety margin, and track use/return (QR/RFID) so the model keeps learning.

## What people in the field report (sources at the end)

| # | Pain point | Who feels it | Evidence |
|---|---|---|---|
| P1 | Loaner sets arrive late; SPD must rush reprocessing or the case is delayed. Guidance: receive 48 h before surgery (72 h for a set new to the facility). | Hospital SPD / OT | AORN review (PMC13408902); hospital policies require ≥24 h |
| P2 | Sets arrive incomplete, damaged or without count sheets / IFU; completeness is hard to confirm. | SPD, OT, distributor | AORN review; r/sterileprocessing threads on rep trays |
| P3 | Non-sterile implants (screws, stems in trays) are reprocessed again and again until used; repeated cycles leave biofilm and surface damage. | Patient safety, SPD, manufacturer quality | Costa et al., *Hygiene* 2022 |
| P4 | Heavy trays: assembly errors, longer processing, staff strain. | SPD | Beyond Clean podcast; AAMI tray weight guidance |
| P5 | Same set booked for back-to-back cases → rushed cycles or immediate-use steam sterilisation. | SPD, scheduling | AORN review |
| P6 | "One case, two records": rep's usage sheet vs hospital record; bill-only payments stall until reconciled; missing implant records break traceability. | Hospital finance, distributor billing, patient safety | Movemedical; Casechek; GHX |
| P7 | ~$28B of orthopaedic field inventory; cost is utilisation, idle days, expiry, emergency freight — not unit count. A set can be worth $65k; sets get lost. | Distributor, manufacturer | mymediset; WebOps; Qmap |
| P8 | Recall: need to know which hospital / patient received a lot. | Manufacturer, hospital | Casechek (traceability) |
| P9 | India: NPPA caps knee implant prices and trade margins (distributor 12–16 %, hospital 4–8 %); hip is not capped. Pricing must be transparent per line. | Distributor, hospital | NPPA notifications; CORR (PMC6260024) |
| P10 | Surgeons keep brand/system preferences (physician preference items). | Surgeon, distributor | PMC5768327 |

## Portals and the feature that answers each pain point

**Surgeon (hospital)** — plan the case and order only what is needed
- Case list and worklist of upcoming surgeries with kit status (P1, P5)
- Biplanar X-ray → 3D → size prediction with ±1 bracket; one click "Request right-size kit" with surgery date (core idea)
- Kit tracking timeline for each case; preference (system) on request (P10)

**Hospital operations (OT / SPD / stores)** — receive, verify, record, return
- Incoming kits board with hours-before-surgery and a late flag at < 48 h (P1)
- Digital manifest check-in: every unit by size / lot / serial, mark missing or damaged (P2)
- Usage capture in OT (scan or tick) → single shared usage record (P6)
- Returns with automatic reconciliation (missing units flagged) (P2, P6)
- Implant register: patient reference ↔ unit / lot, for recalls (P8)
- Bills raised only for used units, to approve (P6)

**Distributor** — fill requests with fewer units, keep inventory moving
- Request inbox with AI-recommended sizes; kit builder that picks units first-expiry-first and lowest reprocess count (P3, P7)
- Dispatch board with on-time-for-48 h SLA (P1)
- Field inventory: where every unit is, idle days, reprocess cycles, expiry (P3, P7)
- Auto invoice from the usage record, line pricing, margin check field (P6, P9)
- Performance: units shipped per case vs a full tray, on-time %, kit hit rate

**Manufacturer** — network view, demand, quality, recalls, model feedback
- Network inventory and utilisation, inventory-to-case ratio (P7)
- Demand by size from actual usage (feeds production planning)
- Reprocessing / expiry risk list (P3)
- Lot trace and recall: lot → hospitals → patient references, one-click quarantine (P8)
- AI feedback: predicted vs actually used size, within-bracket rate (the "keeps learning" loop)

## Shared object: the kit request lifecycle
requested → accepted → dispatched → received (check-in) → used recorded → returned → reconciled → invoiced.
Every step is an audit event with user and timestamp; every unit has lot, serial, expiry and a reprocess counter.

## Free-tier hosting plan (later step)
- Frontend: Vercel / Netlify / GitHub Pages (static)
- API: Render / Railway / Fly free tier (Node)
- Database: Neon or Supabase Postgres free tier (`backend/schema.postgres.sql`); SQLite locally
- Geometry + ML inference: Hugging Face Spaces (CPU) for the FastAPI service; GPU reconstruction stays in Colab/Kaggle notebooks

All catalogue, hospital, distributor and usage data in the app are synthetic and labelled as such.

## Sources
- AORN Journal review, "Addressing Challenges Associated With Loaner Instrument Sets" — https://pmc.ncbi.nlm.nih.gov/articles/PMC13408902/
- Costa et al., "Providing Sterile Orthopedic Implants: Challenges Associated with Multiple Reprocessing of Orthopedic Surgical Trays", Hygiene 2022 — https://www.mdpi.com/2673-947X/2/1/5
- r/sterileprocessing discussions on rep / loaner trays — https://www.reddit.com/r/sterileprocessing/
- mymediset, "Field Inventory Management in MedTech: The $28B Problem" — https://mymediset.net/blog/field-inventory-ties-up-billions-but-the-real-problem-isn-t-the-inventory
- WebOps, "The True Cost of Medical Device Field Inventory" — https://www.webops.com/blog/medical-device-field-inventory-cost
- Qmap, "Orthopedic Field Inventory Loss" — https://www.qmap.io/blog/orthopedic-field-inventory-loss
- Movemedical, "One Surgical Case, Two Records" — https://movemedical.com/post/one-surgical-case-two-records-why-bill-only-payments-stall-without-a-shared-standard
- Casechek, bill-only process and traceability — https://www.casechek.com/how-hospitals-can-strengthen-patient-safety-through-optimized-bill-only-process/
- NPPA medical device notifications — https://nppa.gov.in/medicaldevices-2 ; CORR Asia-Pacific on price capping — https://pmc.ncbi.nlm.nih.gov/articles/PMC6260024/
- Physician preference items — https://pmc.ncbi.nlm.nih.gov/articles/PMC5768327/
