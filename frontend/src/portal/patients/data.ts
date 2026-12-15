// Patient-case types and helpers: reading history files (text / PDF / images) in the browser,
// shrinking X-ray images, and the demo reconstructions used per joint.

export interface RiskFlag {
  level: "red" | "amber";
  text: string;
  action: string;
  evidence?: string;
  source?: string;
}
export interface ImplantNeed {
  component: string;
  family: string;
  sizes: string;
  sized_by: string;
}
export interface Analysis {
  engine: string;
  ai_model?: string;
  ai_note?: string;
  anatomy: "hip" | "knee" | "unknown";
  side: string;
  age: number | null;
  procedure: string;
  diagnosis: string[];
  summary: string;
  implants: ImplantNeed[];
  imaging_needed: string[];
  risk_flags: RiskFlag[];
  missing_info: string[];
  surgeon_questions?: string[];
  checklist: string[];
  evidence: { finding: string; quote: string }[];
}
export interface XrayImage {
  name: string;
  dataUrl: string;
  view: "ap" | "lat" | "unknown";
  from: string; // file it came from
}
export interface PatientCase {
  id: string;
  patient_ref: string;
  age: number | null;
  sex: string;
  side: string;
  anatomy: "hip" | "knee" | "unknown";
  procedure: string;
  status: "intake" | "analysed" | "imaging" | "planned" | "kit_requested";
  history_text: string;
  files: { name: string; kind: string; chars?: number; images?: number }[];
  analysis: Analysis | null;
  imaging: { ap?: XrayImage; lat?: XrayImage; extra?: XrayImage[]; reconstruction?: string };
  plan: Record<string, any> | null;
  kind?: "patient" | "study";
  created_at: string;
  updated_at: string;
  has_ap?: boolean;
  has_lat?: boolean;
}

export const STATUS_LABEL: Record<PatientCase["status"], string> = {
  intake: "History",
  analysed: "AI reviewed",
  imaging: "X-rays added",
  planned: "Planned",
  kit_requested: "Kit requested",
};

/** Demo reconstructions (precomputed by the ML pipelines; they do not come from the uploaded films). */
export const DEMO_RECON = {
  knee: "sim_xray_biplanar_knee_019_l",
  femur: "clinical_xray_biplanar_femur",
  pelvis: "sim_xray_biplanar_pelvis",
};

const demoBase = () => `${(import.meta.env.BASE_URL || "/").replace(/\/$/, "")}/demo-data`;
export const demoUrl = (file: string) => `${demoBase()}/${file}`;

export function guessView(name: string): XrayImage["view"] {
  const n = name.toLowerCase();
  if (/(^|[^a-z])(lat|lateral|side|frog|lt|ml)([^a-z]|$)/.test(n)) return "lat";
  if (/(^|[^a-z])(ap|pa|frontal|front|anteroposterior)([^a-z]|$)/.test(n)) return "ap";
  return "unknown";
}

/** Downscale an image to <= maxPx on its long side (keeps the stored case small). */
export function shrinkImage(src: string, maxPx = 1100): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, maxPx / Math.max(img.width, img.height));
      const c = document.createElement("canvas");
      c.width = Math.round(img.width * s);
      c.height = Math.round(img.height * s);
      const ctx = c.getContext("2d")!;
      ctx.drawImage(img, 0, 0, c.width, c.height);
      resolve(c.toDataURL("image/jpeg", 0.85));
    };
    img.onerror = () => reject(new Error("Could not read image"));
    img.src = src;
  });
}

const readAs = (f: File, how: "text" | "url" | "buf") =>
  new Promise<any>((res, rej) => {
    const r = new FileReader();
    r.onload = () => res(r.result);
    r.onerror = () => rej(r.error);
    if (how === "text") r.readAsText(f);
    else if (how === "url") r.readAsDataURL(f);
    else r.readAsArrayBuffer(f);
  });

/** Read uploaded history files. Text comes out as text; images (and image-only PDF pages) become X-ray candidates. */
export async function readHistoryFiles(files: File[]): Promise<{ text: string; images: XrayImage[]; info: PatientCase["files"]; errors: string[] }> {
  let text = "";
  const images: XrayImage[] = [];
  const info: PatientCase["files"] = [];
  const errors: string[] = [];
  for (const f of files) {
    const name = f.name;
    const ext = name.split(".").pop()?.toLowerCase() || "";
    try {
      if (f.type.startsWith("image/") || ["png", "jpg", "jpeg", "webp", "bmp"].includes(ext)) {
        const url = await shrinkImage(await readAs(f, "url"));
        images.push({ name, dataUrl: url, view: guessView(name), from: name });
        info.push({ name, kind: "image", images: 1 });
      } else if (ext === "pdf" || f.type === "application/pdf") {
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = new URL("pdfjs-dist/build/pdf.worker.min.mjs", import.meta.url).toString();
        const doc = await pdfjs.getDocument({ data: await readAs(f, "buf") }).promise;
        let chars = 0;
        let imgs = 0;
        for (let p = 1; p <= Math.min(doc.numPages, 30); p++) {
          const page = await doc.getPage(p);
          const tc = await page.getTextContent();
          const t = tc.items.map((i: any) => i.str).join(" ").trim();
          chars += t.length;
          if (t) text += `\n[${name} p${p}]\n${t}\n`;
          if (t.length < 120) {
            // little or no text: probably a scanned X-ray page -> keep it as an image candidate
            const vp = page.getViewport({ scale: 1.6 });
            const c = document.createElement("canvas");
            c.width = vp.width;
            c.height = vp.height;
            await page.render({ canvasContext: c.getContext("2d")!, viewport: vp }).promise;
            const url = await shrinkImage(c.toDataURL("image/png"));
            images.push({ name: `${name} · page ${p}`, dataUrl: url, view: guessView(`${name} ${t}`), from: name });
            imgs++;
          }
        }
        info.push({ name, kind: "pdf", chars, images: imgs });
      } else if (["txt", "md", "csv", "json", "rtf", "html", "htm", "xml"].includes(ext) || f.type.startsWith("text/")) {
        const t = String(await readAs(f, "text"));
        text += `\n[${name}]\n${t}\n`;
        info.push({ name, kind: "text", chars: t.length });
      } else {
        errors.push(`${name}: this file type isn't supported yet (use PDF, text or images).`);
      }
    } catch (e: any) {
      errors.push(`${name}: ${e?.message || "could not be read"}`);
    }
  }
  return { text: text.trim(), images, info, errors };
}

export async function loadCsv(file: string): Promise<Record<string, string>[]> {
  const t = await (await fetch(demoUrl(file))).text();
  const lines = t.trim().split(/\r?\n/);
  const split = (l: string) => {
    const out: string[] = [];
    let cur = "";
    let q = false;
    for (const ch of l) {
      if (ch === '"') q = !q;
      else if (ch === "," && !q) {
        out.push(cur);
        cur = "";
      } else cur += ch;
    }
    out.push(cur);
    return out;
  };
  const head = split(lines[0]);
  return lines.slice(1).map((l) => Object.fromEntries(split(l).map((v, i) => [head[i], v])));
}

export const SAMPLE_HISTORY = `68-year-old man. Right knee pain for 3 years, worse on stairs, night pain for 6 months.
Walks 200 m with a stick. Failed physiotherapy and 2 steroid injections.
X-ray (standing AP + lateral): bone-on-bone medial joint space, osteophytes, KL grade 4, about 12° varus.
Past history: type 2 diabetes (HbA1c 7.9), coronary stent in 2019, on clopidogrel and metformin.
Allergy: nickel (skin reaction to a watch strap). BMI 31. Non-smoker.`;
