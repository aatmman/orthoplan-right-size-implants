// Surgical "knowledge brain": step-by-step operation plans for total knee and total hip replacement,
// filled with this patient's numbers from the saved 3D plan, plus what can go wrong and what to have ready.
//
// The steps are general, widely taught technique (mechanical-alignment TKA, posterior-approach THA). They are
// NOT Orthovasive's own surgical technique guide, which is not public: every plan says so. Numbers come only
// from the saved plan; the AI briefing is checked so it cannot add numbers that are not in the plan.
// Decision-support prototype, not for clinical use.
import { isApiKeyConfigured } from "./aiCopilot.js";
import { redact } from "./intakeAI.js";

const LABELS = ["Decision-support prototype, not for clinical use", "approximate, demo-grade"];
const SOURCE_NOTE =
  "General textbook technique (mechanical alignment, measured resection; posterior-approach THA). Not Orthovasive's own surgical technique guide — follow the manufacturer's guide and instruments for exact steps.";
const SOURCE_NOTE_KNEE =
  "General textbook technique (mechanical alignment, measured resection). Not Orthovasive's own surgical technique guide — follow the manufacturer's guide and instruments for exact steps.";
const SOURCE_NOTE_HIP =
  "General textbook technique (posterior-approach THA). Not Orthovasive's own surgical technique guide — follow the manufacturer's guide and instruments for exact steps.";

const f1 = (x) => (x === undefined || x === null || Number.isNaN(Number(x)) ? "—" : Number(x).toFixed(1).replace(/\.0$/, ""));
const sgn = (x) => (Number(x) > 0 ? `+${f1(x)}` : f1(x));

function kneeSteps(k) {
  const n = k.numbers || {};
  const a = k.align || {};
  const t = n.tibial_cut_mm || {};
  const tkeys = Object.keys(t);
  return [
    { id: "prep", title: "Before the day", do: ["Antibiotic within 60 minutes before the cut.", "Tranexamic acid unless the anaesthetist/cardiologist says no (recent clot, new stent).", "Mark the side; confirm implants and sizes in the kit match this plan."] },
    { id: "approach", title: "Open the knee", do: ["Midline skin cut, medial parapatellar arthrotomy.", "Evert or sublux the kneecap; remove osteophytes that change ligament tension."] },
    { id: "distal_femur", title: "Distal femur cut", numbers: [`Valgus ${f1(a.valgus)}° to the shaft`, `Cut medial ${f1(n.distal_femur_cut_mm?.medial)} mm · lateral ${f1(n.distal_femur_cut_mm?.lateral)} mm`, `Flexion ${f1(a.flexion)}°`], do: ["Entry hole just in front of the PCL origin; intramedullary rod.", "Set the valgus angle, check the cut depth with the stylus before cutting."] },
    { id: "femur_size_rotation", title: "Femur size and rotation", numbers: [`Size ${k.femur} (${k.family_name || ""})`, `Outward rotation ${f1(a.extRot)}° to the back condyles`, a.apShift ? `Posterior referencing, part shifted ${sgn(a.apShift)} mm forward to avoid notching` : "Posterior referencing", `Back of femur: medial ${f1(n.posterior_femur_cut_mm?.medial)} · lateral ${f1(n.posterior_femur_cut_mm?.lateral)} mm`, n.anterior_notch_mm > 0 ? `Front: notch risk ${f1(n.anterior_notch_mm)} mm` : "Front: no notching expected"], do: ["Check rotation against the epicondylar axis and Whiteside's line, not just the condyles.", "4-in-1 block of the planned size; feel the front cut with the angel wing before cutting."] },
    { id: "tibia", title: "Tibia cut", numbers: [...tkeys.map((s) => `${s} plateau: ${f1(t[s])} mm`), `Back slope ${f1(a.slope)}°`, `Varus/valgus ${f1(a.tibVarus)}° (0 = square to the shaft)`], do: ["Extramedullary guide over the ankle centre.", `Reference ${n.tibial_cut_reference || "the less worn plateau"}.`, "Protect the MCL and the back of the knee (popliteal vessels) with retractors."] },
    { id: "gaps", title: "Gaps and balance", numbers: [`Bone-only gap vs implant: straight ${sgn(n.extension_gap_vs_implant_mm)} mm · bent ${sgn(n.flexion_gap_vs_implant_mm)} mm`, `Joint line ${sgn(n.joint_line_change_mm)} mm`], do: ["Spacer block: gaps equal and rectangular straight and at 90°.", "Varus knee: release step by step on the inside (deep MCL, posteromedial corner, then more only if needed).", "Valgus knee: release the outside step by step; care with the peroneal nerve in big corrections."] },
    { id: "trial", title: "Trial", numbers: [`Insert ${k.insert_mm} mm`, `Tray ${k.tray}, pointing at the medial third of the tibial tubercle (rotation ${sgn(a.trayRot)}°)`], do: ["Full straight, 120°+ bend, stable at 0°, 30° and 90°.", "Kneecap tracks without a thumb ('no-thumb test')."] },
    ...(k.patella ? [{ id: "patella", title: "Kneecap", numbers: [`Cut ${f1(n.patella_cut_mm)} mm, leave ${f1(n.patella_left_mm)} mm (≥ 12 mm)`, `Button ${k.patella_mm} mm, placed a little to the inside`], do: ["Measure thickness with calipers before and after the cut."] }] : []),
    { id: "cement", title: k.fixation === "uncemented" ? "Final implants (press-fit)" : "Cement and final implants", do: k.fixation === "uncemented" ? ["Clean, dry bone; impact components; check they are fully seated.", "No cement: avoid in weak bone."] : ["Pulse-wash and dry bone.", "Cement tibia, then femur, then kneecap; remove all extra cement (especially at the back).", "Hold the knee straight until the cement sets."] },
    { id: "close", title: "Close", do: ["Final check of movement and kneecap tracking.", "Layered closure; record final sizes and lot numbers (QR scan) for the implant register."] },
  ];
}

const KNEE_RISKS = [
  { risk: "Notching the front of the femur", why: "weakens the bone; fracture later", avoid: "check the anterior cut; shift forward or size up", fix: "stemmed femoral part; protect weight-bearing" },
  { risk: "Cutting the MCL (inside ligament)", why: "knee becomes unstable", avoid: "retractor behind the MCL during tibial cut", fix: "repair it and use a more constrained insert (constrained condylar, e.g. GENIUS EVOCON)" },
  { risk: "Tight straight / loose bent (gap mismatch)", why: "pain, stiffness or instability", avoid: "measure both gaps before final cuts", fix: "tight straight: recut distal femur 2 mm · tight bent: downsize femur or add slope" },
  { risk: "Kneecap tracks badly", why: "pain, dislocation", avoid: "never turn the femur or tray inward", fix: "check rotation; lateral release" },
  { risk: "Popliteal artery injury", why: "limb-threatening", avoid: "retractor at the back, controlled saw depth", fix: "call vascular surgery at once" },
  { risk: "Peroneal nerve palsy", why: "foot drop after big valgus corrections", avoid: "gradual lateral release", fix: "keep knee bent after surgery; nerve review" },
  { risk: "Tibial plateau fracture", why: "keel punch in weak bone", avoid: "gentle punching", fix: "stemmed tray / screws" },
  { risk: "Infection", why: "diabetes, obesity, smoking raise risk", avoid: "sugar control, antibiotic on time, clean theatre", fix: "early washout" },
];
const KNEE_READY = ["Posterior-stabilised insert and box-cut guide (if the PCL fails)", "Thicker inserts (up to 17 mm)", "Constrained insert option", "Tibial extension rods / stems", "Metaphyseal cones (GENIUS Cones) for bone loss"];

function hipSteps(h) {
  const n = h.numbers || {};
  const a = h.align || {};
  return [
    { id: "prep", title: "Before the day", do: ["Antibiotic within 60 minutes before the cut.", "Tranexamic acid unless contraindicated.", "Mark the side; measure leg lengths."] },
    { id: "approach", title: "Open the hip", do: ["Lateral position, posterior approach (or the surgeon's usual).", "Tag the short external rotators and capsule for repair."] },
    { id: "neck_cut", title: "Neck cut", numbers: [`${f1(n.neck_cut_above_lesser_trochanter_mm)} mm above the top of the lesser trochanter`, "About 45° to the shaft, matching the stem's collar line"], do: ["Measure from the lesser trochanter with a ruler before cutting.", "Protect the sciatic nerve."] },
    { id: "socket", title: "Socket (acetabulum)", numbers: [`${h.cup_family_name || "Cup"} ${h.cup_od} mm`, `Ream up to ${f1(n.ream_to_mm)} mm`, `Tilt ${f1(a.incl)}° · forward ${f1(a.antev)}° (safe zone 40±10 / 15±10)`, `Centre shift: inward ${f1(n.cup_centre_shift_mm?.medial)} mm, up ${f1(n.cup_centre_shift_mm?.up)} mm`], do: ["Remove labrum and osteophytes; find the teardrop and transverse ligament.", "Ream towards the floor, not through it; use the transverse ligament to set forward tilt."] },
    ...((n.screws || []).length ? [{ id: "screws", title: "Cup screws", numbers: n.screws.map((s) => `${s.length_mm} mm, 6.5 mm cancellous (${s.path})`), do: ["Only in the back-upper quarter (safe zone).", "Never in the front quarters — big vessels and the obturator nerve are there.", "Check the length with the depth gauge before inserting."] }] : []),
    { id: "liner", title: "Liner", numbers: [`Head ${h.head_mm} mm (${h.head_family_name || ""})`], do: ["Clean the shell; seat the liner fully and check the rim all round."] },
    { id: "femur", title: "Femur", numbers: [`${h.stem_family_name || "Stem"} size ${h.stem}`, `Canal fill about ${f1(n.canal_fill_pct)}%`, `Version change ${sgn(n.stem_version_change_deg)}° from the native neck`], do: h.stem_fixation === "cemented" ? ["Canal plug, wash and dry, cement from the bottom up, centraliser on the stem.", "Tell the anaesthetist before cementing (blood pressure can drop in elderly patients)."] : ["Box chisel, stay lateral; broach size by size up to the planned size.", "Stop when the broach is rotationally stable — do not force (fracture risk)."] },
    { id: "trial", title: "Trial reduction", numbers: [`Neck ${sgn(h.neck_adj)} mm`, `Leg length ${sgn(n.leg_length_change_mm)} mm · offset ${sgn(n.offset_change_mm)} mm`], do: ["Check leg length against the other side.", "Stability: bend 90° + turn in 45°; straight + turn out. Look for impingement."] },
    { id: "close", title: "Final implants and close", do: ["Impact the final stem and head (clean, dry taper).", "Repair capsule and short rotators (lowers dislocation).", "Record final sizes and lot numbers (QR scan)."] },
  ];
}

const HIP_RISKS = [
  { risk: "Femur crack during broaching", why: "big broach in weak bone, uncemented stem", avoid: "gentle broaching; cemented stem if bone is weak", fix: "cerclage wire; longer stem (SIGNATURE LRS) if the crack runs down" },
  { risk: "Dislocation", why: "cup angles off, low offset, weak soft tissue", avoid: "cup in safe zone, restore offset, repair capsule", fix: "longer neck, bigger head, change cup angle, or dual mobility (SIGNATURE Duo)" },
  { risk: "Unequal leg length", why: "stem too high or neck too long", avoid: "measure before and at trial", fix: "change neck length / seat the stem deeper" },
  { risk: "Sciatic nerve injury", why: "posterior approach, lengthening > 4 cm", avoid: "protect the nerve; avoid big lengthening", fix: "release tension, nerve review" },
  { risk: "Bleeding from a screw", why: "screw in the front quarters", avoid: "screws only back-upper; measure depth", fix: "stop, pack, call vascular surgery" },
  { risk: "Cup not stable", why: "soft bone, under-coverage", avoid: "correct reaming", fix: "add screws; multi-hole SIGNATURE NX cup" },
  { risk: "Cement reaction (cemented stem)", why: "elderly, heart disease", avoid: "lavage canal, warn anaesthetist", fix: "anaesthetic support" },
];
const HIP_READY = ["Cerclage wires", "Neck lengths −4 to +8 and the next head size", "Dual mobility cup (SIGNATURE Duo)", "Multi-hole cup and extra screws", "Long revision stem (SIGNATURE LRS)", "Cement and restrictor (backup to uncemented)"];

function alertsFromCase(c) {
  const out = [];
  for (const f of c.analysis?.risk_flags || []) out.push({ level: f.level, text: f.text, action: f.action });
  return out;
}

export function buildSurgicalPlan(c) {
  const plan = c.plan || {};
  if (plan.knee) {
    const k = plan.knee;
    return {
      kind: "tka",
      title: `Total knee replacement · ${c.side || ""}`.trim(),
      implants: [
        { part: "Knee system", value: `${k.family_name || "OURO"} — ${k.material || ""}`, detail: `${k.fixation || "cemented"}` },
        { part: "Femoral part", value: `Size ${k.femur}`, detail: `kit ${(k.kit_femur || []).join(", ")}` },
        { part: "Tibial tray", value: `Size ${k.tray}`, detail: `kit ${(k.kit_tray || []).join(", ")}` },
        { part: "Insert", value: `${k.insert_mm} mm`, detail: `kit ${(k.kit_inserts || []).join(", ")} mm` },
        ...(k.patella ? [{ part: "Kneecap button", value: `${k.patella_mm} mm`, detail: "dome" }] : []),
      ],
      steps: kneeSteps(k),
      risks: KNEE_RISKS,
      have_ready: KNEE_READY,
      alerts: alertsFromCase(c),
      source_note: SOURCE_NOTE_KNEE,
      labels: LABELS,
    };
  }
  if (plan.hip) {
    const h = plan.hip;
    return {
      kind: "tha",
      title: `Total hip replacement · ${c.side || ""}`.trim(),
      implants: [
        { part: "Stem", value: `${h.stem_family_name || "SIGNATURE"} ${h.stem}`, detail: `${h.stem_fixation || ""} · kit ${(h.kit_stems || []).join(", ")}` },
        { part: "Cup", value: `${h.cup_family_name || "SIGNATURE"} ${h.cup_od} mm`, detail: `${h.cup_fixation || ""} · kit ${(h.kit_cups || []).join(", ")} mm` },
        { part: "Head", value: `${h.head_family_name || ""} ${h.head_mm} mm`, detail: `neck ${sgn(h.neck_adj)} mm` },
        ...((h.numbers?.screws || []).length ? [{ part: "Screws", value: h.numbers.screws.map((s) => `${s.length_mm} mm`).join(" + "), detail: "6.5 mm cancellous" }] : []),
      ],
      steps: hipSteps(h),
      risks: HIP_RISKS,
      have_ready: HIP_READY,
      alerts: alertsFromCase(c),
      source_note: SOURCE_NOTE_HIP,
      labels: LABELS,
    };
  }
  return null;
}

// ---------------------------------------------------------------- AI briefing (guard-railed)

const SYSTEM = `You are an assistant to an orthopaedic surgeon (like a senior assistant surgeon).
Write a short pre-operative briefing for THIS case.
Hard rules:
- Use ONLY facts in PLAN (the surgeon's saved plan, the step list, risks and the patient's risk flags). Do not add implant sizes, angles, millimetres, drug names or doses that are not in PLAN.
- If something is not in PLAN, say "not in the plan".
- Plain, simple English, short sentences, no jargon without explanation.
- This is decision support; the surgeon decides. Never say anything is certain or guaranteed.
- 3D models come from TWO X-rays (front + side); never suggest one X-ray is enough.
Format (markdown): **Summary** (2-3 sentences) · **Watch for in this patient** (max 5 bullets, tied to the risk flags and numbers) · **Have ready** (max 5 bullets) · **Ask before surgery** (max 3 bullets).`;

async function llmText(system, user) {
  if (isApiKeyConfigured("GROQ_API_KEY")) {
    for (const model of ["llama-3.3-70b-versatile", "openai/gpt-oss-120b"]) {
      try {
        const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model, temperature: 0.2, max_tokens: 900, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
        });
        if (!r.ok) continue;
        const j = await r.json();
        return { text: j.choices[0].message.content, model: `${model} (Groq)` };
      } catch { /* next */ }
    }
  }
  if (isApiKeyConfigured("GEMINI_API_KEY")) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ systemInstruction: { parts: [{ text: system }] }, contents: [{ role: "user", parts: [{ text: user }] }], generationConfig: { temperature: 0.2 } }),
      });
      if (r.ok) {
        const j = await r.json();
        return { text: j.candidates[0].content.parts[0].text, model: "gemini-2.5-flash (Google AI)" };
      }
    } catch { /* next */ }
  }
  if (isApiKeyConfigured("HF_TOKEN")) {
    try {
      const r = await fetch("https://router.huggingface.co/v1/chat/completions", {
        method: "POST", headers: { Authorization: `Bearer ${process.env.HF_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "google/medgemma-4b-it", temperature: 0.2, max_tokens: 800, messages: [{ role: "system", content: system }, { role: "user", content: user }] }),
      });
      if (r.ok) {
        const j = await r.json();
        return { text: j.choices[0].message.content, model: "google/medgemma-4b-it (Hugging Face)" };
      }
    } catch { /* next */ }
  }
  return null;
}

/** Numbers with a unit (mm, °, degrees, %) in the AI text that do not appear anywhere in the plan are masked. */
export function guardNumbers(text, allowedSource) {
  const nums = (allowedSource.match(/-?\d+(?:\.\d+)?/g) || []).map((x) => Math.abs(Number(x)));
  const allowed = new Set([...nums.map(String), ...nums.map((x) => String(Math.round(x)))]);
  const flagged = [];
  const out = text.replace(/(-?\d+(?:\.\d+)?)\s*(mm|°|degrees?|deg|%|cm|mg|mcg|ml|g|units?|IU)(?![a-z])/gi, (m, num, unit) => {
    if (allowed.has(String(Math.abs(Number(num))))) return m;
    flagged.push(m.trim());
    return "[number removed — not in the plan]";
  });
  return { text: out, flagged };
}

/** Rule-only briefing when no AI key is set (or the AI fails). */
function ruleBrief(sp) {
  const watch = [...sp.alerts.slice(0, 3).map((a) => `${a.text} — ${a.action}`), ...sp.risks.slice(0, 5 - Math.min(3, sp.alerts.length)).map((r) => `${r.risk}: ${r.avoid}`)];
  return [
    `**Summary**\n${sp.title}. ${sp.implants.map((i) => `${i.part}: ${i.value}`).join("; ")}.`,
    `**Watch for in this patient**\n${watch.map((w) => `- ${w}`).join("\n")}`,
    `**Have ready**\n${sp.have_ready.slice(0, 5).map((w) => `- ${w}`).join("\n")}`,
  ].join("\n\n");
}

export async function surgicalBrief(c) {
  const sp = buildSurgicalPlan(c);
  if (!sp) return null;
  const facts = {
    procedure: c.procedure, side: c.side, age: c.age, sex: c.sex,
    risk_flags: (c.analysis?.risk_flags || []).map((f) => ({ level: f.level, text: f.text, action: f.action })),
    implants: sp.implants, steps: sp.steps.map((s) => ({ title: s.title, numbers: s.numbers || [] })), risks: sp.risks, have_ready: sp.have_ready,
    plan_numbers: (c.plan?.knee || c.plan?.hip)?.numbers,
  };
  const factsText = redact(JSON.stringify(facts));
  const ai = await llmText(SYSTEM, `PLAN:\n${factsText}`);
  if (!ai) return { text: ruleBrief(sp), engine: "rules", model: null, flagged: [], labels: LABELS, source_note: SOURCE_NOTE };
  const g = guardNumbers(ai.text, factsText);
  return { text: g.text, engine: "ai", model: ai.model, flagged: g.flagged, labels: LABELS, source_note: SOURCE_NOTE };
}
