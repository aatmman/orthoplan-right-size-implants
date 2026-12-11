/**
 * Context-Aware 3-Model Surgical AI Copilot Router
 *
 * Supported API models (configured via environment variables, never hardcoded):
 *  1. "medgemma"   -> Google MedGemma (google/medgemma-4b-it) via Hugging Face Inference API
 *  2. "groq_llama" -> Meta Llama 3.3 70B Versatile via Groq LPU API
 *  3. "gemini"     -> Google Gemini 2.5 Flash (or BioMistral-7B fallback via HF)
 *
 * When no API key is configured in .env, automatically uses a deterministic
 * surgical engineering rules engine grounded in the live WorkstationStateSnapshot.
 */

export const MODEL_CATALOG = [
  {
    id: "medgemma",
    label: "Google MedGemma 4B (Medical-Trained · HF API)",
    provider: "Hugging Face HAI-DEF",
    envVar: "HF_TOKEN",
    role: "Radiology & orthopaedic clinical reasoning",
  },
  {
    id: "groq_llama",
    label: "Groq Open-Weights (Qwen3.8-27B / GPT-OSS-120B · Groq Fast API)",
    provider: "Groq Cloud LPU",
    envVar: "GROQ_API_KEY",
    role: "Real-time simulation & kit optimization guidance",
  },
  {
    id: "gemini",
    label: "Gemini 2.5 Flash / BioMistral-7B (Multimodal Fallback)",
    provider: "Google AI / HF Biomedical",
    envVar: "GEMINI_API_KEY",
    role: "Multimodal fallback & structured surgical checklists",
  },
];

export function buildSystemInstruction(contextSnapshot = {}) {
  return [
    "You are OrthoCopilot, an AI Surgical Planning & Implant Kit Engineering Assistant embedded inside the Right-Size Implant Kits workstation (built for orthopaedic hip/femur replacement and hospital supply optimization).",
    "",
    "STRICT CLINICAL & ENGINEERING GUARDRAILS:",
    "1. Decision-support prototype ONLY — never issue definitive clinical diagnoses or replace surgeon judgment.",
    "2. Never claim 3D bone reconstruction from a single X-ray: always state that Biplanar X-rays (AP + Lateral) or CT/MRI are required.",
    "3. All mesh measurements and clearances are 'approximate, demo-grade'; all sample catalogs/hospitals are synthetic/literature-calibrated.",
    "4. Ground every answer directly in the LIVE WORKSTATION STATE SNAPSHOT below — cite exact numbers (mm, degrees, %, size IDs, hospital savings) rather than generic advice.",
    "5. Be concise, technical, and structured (bullet points with exact adjustments like 'Downsize 1 size' or 'Reduce varus by 2°' when breach risk is flagged).",
    "",
    "LIVE WORKSTATION STATE SNAPSHOT (JSON):",
    JSON.stringify(contextSnapshot, null, 2),
  ].join("\n");
}

function buildDeterministicFallback(userMessage, contextSnapshot, requestedModel, reason) {
  const m = contextSnapshot?.measurements || {};
  const pred = contextSnapshot?.prediction || {};
  const sim = contextSnapshot?.simulation || {};
  const kit = contextSnapshot?.kit || {};
  const view = contextSnapshot?.activeView || "unknown";
  const q = String(userMessage || "").toLowerCase();

  const lines = [];
  lines.push(`**[Offline Surgical Rules Mode — ${reason}]** *(View: \`${view}\`)*`);

  if (q.includes("simul") || q.includes("fit") || q.includes("breach") || q.includes("angle") || sim.size_id) {
    lines.push("");
    lines.push("**3D Pre-Op Simulation Assessment (approximate, demo-grade):**");
    if (sim.size_id) {
      lines.push(
        `- Active Implant: **Size ${String(sim.size_id).padStart(2, "0")}** | Status: **${sim.status}** | Canal Fill: **${sim.canal_fill_pct}%**`
      );
      lines.push(
        `- Cortical Margin: Outer wall **${sim.min_outer_wall_mm} mm**, Est. Endosteal clearance **${sim.min_endosteal_clearance_mm} mm**`
      );
      lines.push(
        `- Biomechanics Delta: Leg Length **${sim.leg_length_delta_mm >= 0 ? "+" : ""}${sim.leg_length_delta_mm} mm**, Femoral Offset **${sim.femoral_offset_delta_mm >= 0 ? "+" : ""}${sim.femoral_offset_delta_mm} mm**`
      );
      if (sim.status === "CORTICAL_BREACH_RISK") {
        lines.push(
          `- **Actionable Adjustment:** Cortical breach risk detected. Try reducing implant by **1 size** (e.g. Size ${Math.max(1, Number(sim.size_id) - 1)}), dialing **Varus/Valgus** closer to \`0°\`, or reducing seating depth.`
        );
      } else if (sim.status === "UNDERSIZED_LOOSE") {
        lines.push(
          `- **Actionable Adjustment:** Canal fill is below 72%. Test **Size ${Math.min(30, Number(sim.size_id) + 1)}** to verify press-fit stability without cortical breach.`
        );
      } else {
        lines.push(
          `- **Actionable Adjustment:** Current placement achieves safe press-fit clearance. Lock this plan to carry the **±1 surgical bracket** into the sterile kit request.`
        );
      }
    } else if (m.head_diameter_mm) {
      lines.push(
        `- Patient Geometry: Head Ø **${m.head_diameter_mm} mm**, NSA **${m.neck_shaft_angle_confidence === "measured" ? m.neck_shaft_angle_deg + "° (reference only)" : "not reliably measurable"}**, Canal **${m.canal_width_mm} mm**.`
      );
      if (pred.predicted_label) {
        lines.push(
          `- Recommended Starting Stem: **${pred.predicted_label}** (Margin bracket: ${(pred.margin_sizes || []).join(", ")}, Confidence: **${pred.confidence_band}**).`
        );
      }
    }
  }

  if (q.includes("kit") || q.includes("hospital") || q.includes("save") || q.includes("steril") || q.includes("track")) {
    if (kit.hospital) {
      lines.push("");
      lines.push(`**Hospital Kit & Sterilisation Impact (${kit.hospital} — Synthetic):**`);
      lines.push(
        `- Right-sized kit ships **${kit.sizes_shipped_after} sizes** vs. **${kit.sizes_shipped_before}** standard (**-${kit.size_reduction_pct}%**), covering **${Math.round((kit.buffered_coverage_achieved || 0) * 100)}%** of historical demand with ±1 safety margin.`
      );
      lines.push(
        `- Operational savings: **${kit.resterilisations_saved_total}** re-sterilisation cycles saved and **${kit.transport_trips_saved}** tray shuttle trips avoided across ${kit.total_historical_cases} cases.`
      );
    }
  }

  if (lines.length <= 2) {
    lines.push(
      `- Active Case: **${contextSnapshot?.caseId || "None"}** | Predicted Size: **${pred.predicted_label || "N/A"}** | Simulator: **${sim.status || "Ready"}**.`
    );
    lines.push(
      "- Ask me to evaluate cortical clearance, adjust varus/valgus/anteversion, compare ±1 implant sizes, or summarize hospital kit savings."
    );
  }

  lines.push("");
  lines.push(`_To enable live ${requestedModel} responses, set \`${MODEL_CATALOG.find((x) => x.id === requestedModel)?.envVar || "GROQ_API_KEY"}\` in your environment._`);
  return lines.join("\n");
}

export function isApiKeyConfigured(envVar) {
  const val = String(process.env[envVar] || "").trim();
  if (!val) return false;
  if (val.includes("_your_") || val.endsWith("_here")) return false;
  return true;
}

async function callGroqLlama(systemPrompt, history, userMessage) {
  if (!isApiKeyConfigured("GROQ_API_KEY")) return null;
  const apiKey = process.env.GROQ_API_KEY.trim();
  const messages = [
    { role: "system", content: systemPrompt },
    ...history.slice(-6).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: userMessage },
  ];
  const groqModels = [
    "qwen/qwen3.8-27b",
    "openai/gpt-oss-120b",
    "llama-3.3-70b-versatile",
    "openai/gpt-oss-20b",
  ];
  let lastErr = "No Groq model available";
  for (const model of groqModels) {
    const resp = await fetch("https://api.groq.com/openai/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        model,
        messages,
        temperature: 0.2,
        max_tokens: 1200,
      }),
    });
    if (!resp.ok) {
      lastErr = `Groq (${model}) HTTP ${resp.status}`;
      continue;
    }
    const data = await resp.json();
    const reply = String(data.choices?.[0]?.message?.content || "").trim();
    if (reply) {
      return {
        reply,
        modelUsed: `${model} (Groq)`,
        providerMode: "live_api",
      };
    }
  }
  throw new Error(lastErr);
}

async function callHuggingFaceMedical(systemPrompt, history, userMessage, modelId = "google/medgemma-4b-it") {
  if (!isApiKeyConfigured("HF_TOKEN")) return null;
  const token = process.env.HF_TOKEN;
  const messages = [
    { role: "system", content: systemPrompt },
    ...history.slice(-4).map((m) => ({ role: m.role, content: m.content })),
    { role: "user", content: userMessage },
  ];
  const resp = await fetch("https://router.huggingface.co/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model: modelId,
      messages,
      temperature: 0.2,
      max_tokens: 500,
    }),
  });
  if (!resp.ok) throw new Error(`HF (${modelId}) HTTP ${resp.status}`);
  const data = await resp.json();
  return {
    reply: data.choices?.[0]?.message?.content || "",
    modelUsed: `${modelId} (Hugging Face)`,
    providerMode: "live_api",
  };
}

async function callGemini(systemPrompt, history, userMessage) {
  if (!isApiKeyConfigured("GEMINI_API_KEY")) return null;
  const apiKey = process.env.GEMINI_API_KEY;
  const contents = [
    ...history.slice(-6).map((m) => ({
      role: m.role === "assistant" ? "model" : "user",
      parts: [{ text: m.content }],
    })),
    { role: "user", parts: [{ text: userMessage }] },
  ];
  const resp = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey)}`,
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents,
        generationConfig: { temperature: 0.2, maxOutputTokens: 550 },
      }),
    }
  );
  if (!resp.ok) throw new Error(`Gemini HTTP ${resp.status}`);
  const data = await resp.json();
  const text = data.candidates?.[0]?.content?.parts?.[0]?.text || "";
  return {
    reply: text,
    modelUsed: "gemini-2.5-flash (Google AI)",
    providerMode: "live_api",
  };
}

export async function runSurgicalCopilot({ model = "medgemma", message, history = [], contextSnapshot = {} }) {
  const systemPrompt = buildSystemInstruction(contextSnapshot);
  const attempts = [];

  if (model === "medgemma") {
    attempts.push(
      () => callHuggingFaceMedical(systemPrompt, history, message, "google/medgemma-4b-it"),
      () => callHuggingFaceMedical(systemPrompt, history, message, "BioMistral/BioMistral-7B"),
      () => callGroqLlama(systemPrompt, history, message),
      () => callGemini(systemPrompt, history, message)
    );
  } else if (model === "groq_llama") {
    attempts.push(
      () => callGroqLlama(systemPrompt, history, message),
      () => callGemini(systemPrompt, history, message),
      () => callHuggingFaceMedical(systemPrompt, history, message, "google/medgemma-4b-it")
    );
  } else {
    attempts.push(
      () => callGemini(systemPrompt, history, message),
      () => callHuggingFaceMedical(systemPrompt, history, message, "BioMistral/BioMistral-7B"),
      () => callGroqLlama(systemPrompt, history, message)
    );
  }

  let lastError = "No API key set in .env (HF_TOKEN / GROQ_API_KEY / GEMINI_API_KEY)";
  for (const fn of attempts) {
    try {
      const result = await fn();
      if (result && result.reply) {
        return result;
      }
    } catch (err) {
      lastError = err.message;
    }
  }

  return {
    reply: buildDeterministicFallback(message, contextSnapshot, model, lastError),
    modelUsed: "deterministic-surgical-rules-v2",
    providerMode: "deterministic_offline_fallback",
  };
}

