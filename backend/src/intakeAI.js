// Patient-history intake analysis: reads the history a surgeon types or uploads and proposes the procedure,
// the implants it needs (Orthovasive families), the X-rays required, risk flags and a pre-op checklist.
//
// Two engines, always both:
//  1. a rule engine (no network, always available, every finding cites the words that triggered it);
//  2. an LLM (Groq -> Gemini -> Hugging Face, whichever key is configured) asked for the same JSON.
// The LLM result is validated; anything invalid falls back to the rules. Identifying details are
// stripped before any text leaves the server. Decision-support prototype, not for clinical use.
import { isApiKeyConfigured } from "./aiCopilot.js";

const LABELS = ["Decision-support prototype, not for clinical use", "approximate, demo-grade"];

/** Remove obvious identifiers before text is sent to an outside AI service. */
export function redact(text = "") {
  return String(text)
    .replace(/\b(patient\s*)?name\s*[:\-]\s*[^\n.,;]+/gi, "Name: [removed]")
    .replace(/\b([Mm]r|[Mm]rs|[Mm]s|[Ss]hri|[Ss]mt|[Dd]r|MR|MRS)\.?\s+[A-Z][a-z]+(\s+[A-Z][a-z]+)?/g, "[name removed]")
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, "[email removed]")
    .replace(/(\+?\d[\d\s-]{8,}\d)/g, "[number removed]")
    .replace(/\b(mrn|uhid|ip\s*no|aadhaar|abha)\s*[:#]?\s*[\w-]+/gi, "$1: [removed]");
}

const has = (t, re) => re.test(t);
const find = (t, re) => {
  const m = t.match(re);
  return m ? m[0] : null;
};

const IMPLANTS = {
  tha: [
    { component: "Femoral stem", family: "Orthovasive SIGNATURE uncemented", sizes: "0–8", sized_by: "canal width on the 3D femur" },
    { component: "Femoral head", family: "Orthovasive modular head (CoCrMo or ceramic)", sizes: "28 / 32 / 36 mm", sized_by: "cup liner inner size" },
    { component: "Acetabular cup + liner", family: "Orthovasive SIGNATURE or AVATAR cup", sizes: "44–64 mm", sized_by: "socket size (estimated from femoral head)" },
  ],
  hemi: [
    { component: "Femoral stem", family: "Orthovasive SIGNATURE uncemented", sizes: "0–8", sized_by: "canal width on the 3D femur" },
    { component: "Bipolar / unipolar head", family: "not in our Orthovasive tables yet", sizes: "matched to native head", sized_by: "femoral head diameter on the 3D femur" },
  ],
  revision_hip: [
    { component: "Revision stem", family: "Orthovasive SIGNATURE LRS", sizes: "12–21 mm × 200/245/275 mm", sized_by: "canal width below the old implant" },
  ],
  tka: [
    { component: "Femoral component", family: "Orthovasive OURO CR (TiNbN coated)", sizes: "A–H", sized_by: "femur AP depth on the 3D knee" },
    { component: "Tibial tray", family: "Orthovasive OURO tibial tray", sizes: "1–7", sized_by: "tibia ML width on the 3D knee" },
    { component: "Tibial insert", family: "OURO UHMWPE insert", sizes: "7–17 mm thick", sized_by: "gap balance in theatre (code from femur + tray size)" },
    { component: "Patella button", family: "OURO dome, 3 pegs", sizes: "26 mm", sized_by: "patella width (if resurfaced)" },
  ],
};

export function ruleAnalysis(rawText = "", form = {}) {
  const t = ` ${String(rawText).toLowerCase()} ${String(form.complaint || "").toLowerCase()} `;
  const ev = []; // evidence: [finding, quote]
  const q = (re) => find(t, re);

  // anatomy
  const kneeHit = q(/\b(knee|tka|tkr|genu|tibial plateau|patell\w*|varus knee|valgus knee)\b/);
  const hipHit = q(/\b(hip|tha|thr|acetabul\w*|femoral neck|neck of femur|nof|avn|avascular necrosis|femoral head|intertrochanteric)\b/);
  let anatomy = kneeHit && !hipHit ? "knee" : hipHit && !kneeHit ? "hip" : kneeHit && hipHit ? (t.indexOf(kneeHit) < t.indexOf(hipHit) ? "knee" : "hip") : "unknown";
  if (form.anatomy && form.anatomy !== "auto") anatomy = form.anatomy;
  if (kneeHit) ev.push(["Knee mentioned", kneeHit.trim()]);
  if (hipHit) ev.push(["Hip mentioned", hipHit.trim()]);

  // side
  let side = form.side && form.side !== "auto" ? form.side : null;
  if (!side) {
    const s = q(/\b(left|right|bilateral|both)\b/);
    side = s ? (s.trim() === "both" ? "bilateral" : s.trim()) : "not stated";
    if (s) ev.push(["Side", s.trim()]);
  }

  // diagnosis -> procedure
  const fracture = q(/\b(fracture|#\s*neck|displaced|garden\s*(iii|iv|3|4))\b/);
  const revision = q(/\b(revision|loosening|failed (thr|tha|tkr|tka|arthroplasty)|periprosthetic|previous (thr|tha|tkr|tka) )\b/);
  const oa = q(/\b(osteoarthritis|oa\b|arthritis|kellgren|kl\s*grade|grade\s*(3|4|iii|iv)|bone[- ]on[- ]bone|joint space (loss|narrowing))\b/);
  const ra = q(/\b(rheumatoid|ra\b|inflammatory arthritis|ankylosing)\b/);
  const avn = q(/\b(avn|avascular necrosis|osteonecrosis)\b/);
  const age = Number(form.age) || Number((t.match(/\b(\d{2})\s*(y|yr|yrs|years?)\b/) || [])[1]) || null;

  let procedure = "Unclear — more history needed";
  let key = null;
  if (anatomy === "knee") {
    if (revision) { procedure = "Revision total knee replacement"; key = null; ev.push(["Revision words", revision.trim()]); }
    else { procedure = "Primary total knee replacement (TKA)"; key = "tka"; }
  } else if (anatomy === "hip") {
    if (revision) { procedure = "Revision hip replacement"; key = "revision_hip"; ev.push(["Revision words", revision.trim()]); }
    else if (fracture && age && age >= 75 && !oa) { procedure = "Hip hemiarthroplasty (femoral neck fracture, older patient)"; key = "hemi"; ev.push(["Fracture", fracture.trim()]); }
    else { procedure = "Primary total hip replacement (THA)"; key = "tha"; if (fracture) ev.push(["Fracture", fracture.trim()]); }
  }
  const diagnosis = [oa && "osteoarthritis", ra && "inflammatory arthritis", avn && "avascular necrosis", fracture && "fracture", revision && "failed / loose implant"].filter(Boolean);

  // risk flags
  const flags = [];
  // skip negated mentions: "non-smoker", "no diabetes", "denies DVT", "not on warfarin"
  const negated = (idx) => /(non[- ]?|\bno\s+|\bnot\s+(on\s+)?|denies\s+|\bnever\s+|nil\s+|without\s+)$/.test(t.slice(Math.max(0, idx - 14), idx));
  const flag = (re, level, text, action) => {
    const g = new RegExp(re.source, "g");
    let m;
    while ((m = g.exec(t))) {
      if (!negated(m.index)) {
        flags.push({ level, text, action, evidence: m[0].trim() });
        return;
      }
      if (m[0].length === 0) g.lastIndex++;
    }
  };
  flag(/\b(diabet\w*|dm\b|t2dm|hba1c)\b/, "amber", "Diabetes", "Check HbA1c; higher infection risk if poorly controlled.");
  flag(/\b(warfarin|apixaban|rivaroxaban|dabigatran|clopidogrel|heparin|anticoagula\w*|blood thinner)\b/, "red", "On blood thinners", "Plan when to stop and bridge with the physician.");
  flag(/\b(nickel|metal allerg\w*|cobalt allerg\w*|chromium allerg\w*)\b/, "amber", "Metal allergy", "Consider coated / nickel-free bearing surfaces (OURO is TiNbN coated); confirm with patch-test history.");
  flag(/\b(osteopor\w*|osteopenia|low bone density|t-score)\b/, "amber", "Weak bone (osteoporosis)", "Uncemented stem may not grip well; consider cemented fixation.");
  flag(/\b(smok\w*|tobacco|bidi|cigarette)\b/, "amber", "Smoker", "Higher wound and loosening risk; advise stopping before surgery.");
  flag(/\b(ckd|renal failure|kidney disease|dialysis|creatinine)\b/, "amber", "Kidney disease", "Check renal function; dose antibiotics and painkillers.");
  flag(/\b(anaemi\w*|anemi\w*|low hb|hb\s*[:=]?\s*[5-9](\.\d)?\b)\b/, "amber", "Anaemia", "Correct before surgery; cross-match blood.");
  flag(/\b(dvt|pulmonary embol\w*|\bpe\b|clot)\b/, "red", "Past blood clot", "High clot risk: plan prophylaxis.");
  flag(/\b(infection|septic|osteomyelitis|discharging sinus)\b/, "red", "Infection history", "Rule out active infection (CRP/ESR, aspirate) before implanting.");
  if (q(/\b(steroid|cortisone|depo-?medrol|triamcinolone)\s+(\w+\s+)?injections?|\binjections?\b[^.]{0,20}\bsteroid/))
    flag(/\b(steroid|cortisone|depo-?medrol|triamcinolone)\s+(\w+\s+)?injections?|\binjections?\b[^.]{0,20}\bsteroid/, "amber", "Steroid injections in the joint", "Leave at least 3 months after the last injection before surgery (infection risk).");
  else flag(/\b(steroid|prednisol\w*)\b/, "amber", "Steroid tablets", "Bone and wound healing risk.");
  flag(/\b(cardiac|heart failure|ihd|cad|stent|mi\b|myocardial)\b/, "amber", "Heart disease", "Get cardiology / anaesthesia clearance.");
  flag(/\b(previous surgery|plate|screws?|nail|k-wire|hardware|implant in situ)\b/, "amber", "Old hardware or previous surgery", "Plan removal tools; it may block the stem or cut.");
  const bmi = Number((t.match(/\bbmi\s*[:=]?\s*(\d{2}(\.\d)?)/) || [])[1]) || null;
  if (bmi && bmi >= 35) flags.push({ level: "amber", text: `BMI ${bmi}`, action: "Higher complication risk; longer instruments may be needed.", evidence: `bmi ${bmi}` });
  if (age && age >= 80) flags.push({ level: "amber", text: `Age ${age}`, action: "Frailty, delirium and fall risk; anaesthesia review.", evidence: `${age}` });
  const deformity = q(/\b(\d{2})\s*(°|deg|degrees?)?\s*(of\s+)?(varus|valgus)|severe (varus|valgus)|flexion contracture/);
  if (anatomy === "knee" && deformity) flags.push({ level: "amber", text: "Marked deformity", action: "May need a more constrained knee or extra releases; have options in the kit.", evidence: deformity.trim() });
  if (anatomy === "hip" && q(/\bdysplasia|ddh|protrusio\b/)) flags.push({ level: "amber", text: "Abnormal socket (dysplasia / protrusio)", action: "Cup size and position may differ from the head estimate; plan on the pelvis 3D.", evidence: q(/\bdysplasia|ddh|protrusio\b/).trim() });

  const imaging_needed =
    anatomy === "knee"
      ? ["Standing AP (front) knee X-ray", "Lateral (side) knee X-ray", "Both are needed for 3D — one view is not enough", "Optional: full-leg standing film for alignment"]
      : anatomy === "hip"
        ? ["AP pelvis X-ray (both hips)", "Lateral hip X-ray of the operated side", "Both are needed for 3D — one view is not enough", "Calibration marker on the film if possible (for true size)"]
        : ["Tell us which joint: hip or knee"];

  const missing = [];
  if (!age) missing.push("Age");
  if (side === "not stated") missing.push("Which side (left / right)");
  if (!bmi) missing.push("Weight and height (BMI)");
  if (!q(/\ballerg/)) missing.push("Allergies (especially metal)");
  if (!q(/\b(medications?|medicines?|drugs?|tab\.?|tablets?|on\s+[a-z]{4,})\b/)) missing.push("Current medicines");
  if (anatomy === "unknown") missing.push("Which joint and what the X-ray shows");

  const checklist = [
    "Consent explained: risks, benefits, alternatives",
    "Blood tests: CBC, renal function, HbA1c (if diabetic), coagulation",
    "Anaesthesia fitness review",
    "Blood group and cross-match",
    "Skin over the joint checked (no wounds or infection)",
    anatomy === "knee" ? "Check range of motion and ligament stability" : "Measure leg-length difference",
    "Plan the kit: predicted size ±1 for each component",
  ];

  return {
    engine: "rules",
    anatomy,
    side,
    age,
    procedure,
    diagnosis,
    implants: key ? IMPLANTS[key] : [],
    imaging_needed,
    risk_flags: flags,
    missing_info: missing,
    checklist,
    evidence: ev.map(([finding, quote]) => ({ finding, quote })),
    summary:
      anatomy === "unknown"
        ? "Not enough detail to tell the joint or procedure yet."
        : `${procedure}${side && side !== "not stated" ? `, ${side} side` : ""}.${diagnosis.length ? ` History suggests ${diagnosis.join(", ")}.` : ""} ${flags.length ? `${flags.length} risk flag(s) to review.` : "No risk flags found in the text."}`,
    labels: LABELS,
  };
}

const SCHEMA_HINT = `Return ONLY a JSON object with these keys:
{"anatomy":"hip"|"knee"|"unknown","side":"left"|"right"|"bilateral"|"not stated","age":number|null,
 "procedure":string,"diagnosis":[string],"summary":string (2-3 plain sentences),
 "risk_flags":[{"level":"red"|"amber","text":string,"action":string,"evidence":string (exact words from the history)}],
 "missing_info":[string],"surgeon_questions":[string]}
Rules: plain simple English. Quote evidence exactly from the history. Never invent facts not in the text.
Do not diagnose with certainty: this is decision support for a surgeon. Never suggest building 3D from one X-ray.`;

async function llmJson(text) {
  const prompt = `${SCHEMA_HINT}\n\nPATIENT HISTORY (identifiers removed):\n${text.slice(0, 12000)}`;
  if (isApiKeyConfigured("GROQ_API_KEY")) {
    for (const model of ["llama-3.3-70b-versatile", "openai/gpt-oss-120b"]) {
      try {
        const r = await fetch("https://api.groq.com/openai/v1/chat/completions", {
          method: "POST",
          headers: { Authorization: `Bearer ${process.env.GROQ_API_KEY}`, "Content-Type": "application/json" },
          body: JSON.stringify({ model, temperature: 0.1, max_tokens: 1200, response_format: { type: "json_object" },
            messages: [{ role: "system", content: "You are an orthopaedic pre-op intake assistant." }, { role: "user", content: prompt }] }),
        });
        if (!r.ok) continue;
        const j = await r.json();
        return { json: JSON.parse(j.choices[0].message.content), model: `${model} (Groq)` };
      } catch { /* try next */ }
    }
  }
  if (isApiKeyConfigured("GEMINI_API_KEY")) {
    try {
      const r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(process.env.GEMINI_API_KEY)}`, {
        method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ contents: [{ role: "user", parts: [{ text: prompt }] }], generationConfig: { temperature: 0.1, responseMimeType: "application/json" } }),
      });
      if (r.ok) {
        const j = await r.json();
        return { json: JSON.parse(j.candidates[0].content.parts[0].text), model: "gemini-2.5-flash (Google AI)" };
      }
    } catch { /* fall through */ }
  }
  if (isApiKeyConfigured("HF_TOKEN")) {
    try {
      const r = await fetch("https://router.huggingface.co/v1/chat/completions", {
        method: "POST", headers: { Authorization: `Bearer ${process.env.HF_TOKEN}`, "Content-Type": "application/json" },
        body: JSON.stringify({ model: "google/medgemma-4b-it", temperature: 0.1, max_tokens: 1000, messages: [{ role: "user", content: prompt }] }),
      });
      if (r.ok) {
        const j = await r.json();
        const s = j.choices[0].message.content; const a = s.indexOf("{"), b = s.lastIndexOf("}");
        return { json: JSON.parse(s.slice(a, b + 1)), model: "google/medgemma-4b-it (Hugging Face)" };
      }
    } catch { /* fall through */ }
  }
  return null;
}

const oneOf = (v, opts, d) => (opts.includes(v) ? v : d);

export async function analyzeHistory(rawText = "", form = {}) {
  const rules = ruleAnalysis(rawText, form);
  const clean = redact([form.complaint, rawText].filter(Boolean).join("\n"));
  let ai = null;
  try {
    ai = await llmJson(`Age: ${form.age || "?"}; Sex: ${form.sex || "?"}; Side given: ${form.side || "?"}\n${clean}`);
  } catch { ai = null; }
  if (!ai || typeof ai.json !== "object") return { ...rules, ai_note: "No AI key configured or the AI call failed — showing the rule engine only." };

  const j = ai.json;
  const lower = clean.toLowerCase();
  // keep only AI flags whose evidence really appears in the text (stops invented findings)
  const aiFlags = Array.isArray(j.risk_flags)
    ? j.risk_flags.filter((f) => f && f.text && (!f.evidence || lower.includes(String(f.evidence).toLowerCase().slice(0, 40))))
        .map((f) => ({ level: oneOf(f.level, ["red", "amber"], "amber"), text: String(f.text), action: String(f.action || ""), evidence: String(f.evidence || ""), source: "ai" }))
    : [];
  // drop AI flags that repeat a rule flag (same quoted words, or same topic word)
  const topic = (x) => String(x).toLowerCase().match(/diabet|thinner|anticoag|clopidogrel|warfarin|allerg|nickel|osteopor|osteopen|bone density|smok|kidney|renal|anaemi|anemi|clot|dvt|infect|steroid|heart|cardiac|stent|hardware|bmi|obes|age|deformit|varus|valgus|dysplasia/g) || [];
  const norm = (w) => ({ anticoag: "thinner", clopidogrel: "thinner", warfarin: "thinner", nickel: "allerg", renal: "kidney", anemi: "anaemi", dvt: "clot", cardiac: "heart", stent: "heart", obes: "bmi", varus: "deformit", valgus: "deformit", osteopen: "osteopor", "bone density": "osteopor" }[w] || w);
  const ruleTopics = new Set(rules.risk_flags.flatMap((f) => [...topic(f.text), ...topic(f.evidence)].map(norm)));
  const seen = new Set(rules.risk_flags.map((f) => f.text.toLowerCase()));
  const dup = (f) => [...topic(f.text), ...topic(f.evidence)].map(norm).some((w) => ruleTopics.has(w));
  const anatomy = form.anatomy && form.anatomy !== "auto" ? form.anatomy : oneOf(j.anatomy, ["hip", "knee", "unknown"], rules.anatomy);
  // procedure / implant list stay rule-driven when the joint matches (keeps implant families tied to real catalogue rows)
  const merged = anatomy === rules.anatomy ? rules : ruleAnalysis(rawText, { ...form, anatomy });
  return {
    ...merged,
    engine: "rules + ai",
    ai_model: ai.model,
    anatomy,
    side: merged.side !== "not stated" ? merged.side : oneOf(j.side, ["left", "right", "bilateral", "not stated"], "not stated"),
    age: merged.age || (Number.isFinite(j.age) ? j.age : null),
    summary: typeof j.summary === "string" && j.summary.length > 10 ? j.summary : merged.summary,
    diagnosis: Array.from(new Set([...(merged.diagnosis || []), ...(Array.isArray(j.diagnosis) ? j.diagnosis.map(String) : [])])).slice(0, 6),
    risk_flags: [...merged.risk_flags, ...aiFlags.filter((f) => !seen.has(f.text.toLowerCase()) && !dup(f))],
    missing_info: Array.from(new Set([...(merged.missing_info || []), ...(Array.isArray(j.missing_info) ? j.missing_info.map(String) : [])])).slice(0, 10),
    surgeon_questions: Array.isArray(j.surgeon_questions) ? j.surgeon_questions.map(String).slice(0, 6) : [],
  };
}
