import type { MaterialKey } from "../../components/ImplantMeshes";
import type { PatientCase } from "./data";

/**
 * Orthovasive (Biorad Medisys) implant families, from the product pages and brochures on orthovasive.com
 * (read 12 Dec 2026). Sizes come from the brochure CSVs in data/orthovasive/. Where a family's sizes are
 * not published, `sizeTable` names the table used as a stand-in and `sizeNote` says so.
 */
export interface Family {
  id: string;
  name: string;
  part: "knee" | "stem" | "cup" | "head";
  design: string;
  fixation: "cemented" | "uncemented" | "either";
  material: MaterialKey;
  materialText: string;
  bearing?: string;
  revision?: boolean;
  ps?: boolean; // knee: posterior-stabilised (box cut)
  dual?: boolean; // cup: dual mobility
  sizeTable?: string; // CSV family name (knee_femoral.csv / hip_stems.csv / hip_cups_liners.csv)
  sizeNote?: string;
  goodFor: string[];
  watch?: string[];
  url: string;
}

const OV = "https://www.orthovasive.com/product/";

export const KNEE_FAMILIES: Family[] = [
  { id: "ouro_cr", name: "OURO CR (Gold knee)", part: "knee", design: "Cruciate-retaining, single radius, up to 155° flexion", fixation: "cemented", material: "tinbn", materialText: "CoCrMo femur with gold TiNbN coating; tray CoCr; UHMWPE insert", sizeTable: "OURO CR (CoCrMo, TiNbN coated)", goodFor: ["PCL intact", "metal (nickel/cobalt) sensitivity — coating lowers ion release", "younger, active patients"], url: `${OV}ouro-ps-cr/` },
  { id: "ouro_ps", name: "OURO PS (Gold knee)", part: "knee", design: "Posterior-stabilised (cam and post), single radius", fixation: "cemented", material: "tinbn", materialText: "CoCrMo femur with gold TiNbN coating; UHMWPE insert with post", ps: true, sizeTable: "OURO CR (CoCrMo, TiNbN coated)", sizeNote: "OURO PS sizes are not listed separately; the OURO CR size table is used.", goodFor: ["PCL damaged or released", "deformity ≥ 15°", "rheumatoid arthritis", "metal sensitivity"], watch: ["box cut removes more bone from the notch"], url: `${OV}ouro-ps-cr/` },
  { id: "ouro_excel_mpk", name: "OURO Excel Medial Pivot", part: "knee", design: "Medial pivot (ball-in-socket medially, glides laterally), CR or PS use", fixation: "cemented", material: "tinbn", materialText: "TiNbN gold-coated femur; Vitamin-E stabilised polyethylene", sizeTable: "EXCEL MPK (medial pivot)", goodFor: ["natural-feeling knee, active patients", "metal sensitivity"], url: `${OV}ouro-excel-medial-pivot-knee/` },
  { id: "excel_mpk", name: "EXCEL MPK", part: "knee", design: "Medial pivot, up to 155° flexion, 15° rotation", fixation: "cemented", material: "cocr", materialText: "CoCrMo femur and tray; UHMWPE anatomic insert", sizeTable: "EXCEL MPK (medial pivot)", goodFor: ["standard primary TKA wanting medial-pivot motion"], watch: ["cobalt-chrome: avoid with proven nickel/cobalt allergy"], url: `${OV}excel-mpk/` },
  { id: "concor", name: "CONCOR uncemented medial pivot", part: "knee", design: "Cementless medial pivot, press-fit", fixation: "uncemented", material: "ti_porous", materialText: "CoCr and Ti6Al4V with trabecular titanium lattice; Vitamin-E poly", sizeTable: "EXCEL MPK (medial pivot)", sizeNote: "CONCOR sizes are not published; the EXCEL MPK size table is used as a stand-in.", goodFor: ["younger (< 65), active, good bone", "avoid cement"], watch: ["needs good bone — not for osteoporosis"], url: `${OV}concor-uncemented-medial-pivot-knee/` },
  { id: "genuin_ps", name: "GENUIN PS", part: "knee", design: "Posterior-stabilised, dovetail insert lock, 8 femoral / 7 tibial sizes, US FDA 510(k)", fixation: "cemented", material: "cocr", materialText: "Material per brochure (shown as cobalt-chrome)", ps: true, sizeTable: "OURO CR (CoCrMo, TiNbN coated)", sizeNote: "GENUIN sizes are not published; the OURO CR table is used as a stand-in.", goodFor: ["PCL deficient", "deformity"], url: `${OV}genuin-ps/` },
  { id: "genius_cr", name: "GENIUS CR", part: "knee", design: "Cruciate-retaining, single radius, US FDA 510(k)", fixation: "cemented", material: "cocr", materialText: "Material per brochure (shown as cobalt-chrome)", sizeTable: "OURO CR (CoCrMo, TiNbN coated)", sizeNote: "GENIUS CR dimensions are not published; the OURO CR table is used as a stand-in.", goodFor: ["PCL intact, standard primary"], url: `${OV}genius-cr/` },
  { id: "genius_evocon", name: "GENIUS EVOCON (revision)", part: "knee", design: "Constrained condylar: large post + deep box; stems and augments", fixation: "cemented", material: "cocr", materialText: "CoCr; stems and augments", ps: true, revision: true, sizeTable: "OURO CR (CoCrMo, TiNbN coated)", sizeNote: "Revision sizes not published; OURO CR table used as a stand-in.", goodFor: ["revision TKA", "collateral ligament laxity", "bone loss"], url: `${OV}genius-evocon/` },
];

export const STEM_FAMILIES: Family[] = [
  { id: "signature", name: "SIGNATURE stem", part: "stem", design: "Double-taper, HA coated, compaction broach-only, 9 sizes", fixation: "uncemented", material: "ti_ha", materialText: "Forged Ti6Al4V ELI with hydroxyapatite (HA) coating", sizeTable: "SIGNATURE", goodFor: ["good bone (Dorr A/B)", "age < 75"], watch: ["weak bone: risk of fracture or subsidence"], url: `${OV}signature-stem/` },
  { id: "avatar_nx", name: "AVATAR NX stem", part: "stem", design: "Double-taper with metaphyseal flare, 135° neck", fixation: "uncemented", material: "ti_ha", materialText: "Forged Ti6Al4V ELI, HA coated", sizeTable: "AVATAR NX", goodFor: ["good bone, wider proximal femur (flare)"], url: `${OV}avatar-nx-stem/` },
  { id: "avatar_nxt", name: "AVATAR NXT stem (cemented)", part: "stem", design: "Polished double-taper, collarless, PE centraliser, 12/14 taper", fixation: "cemented", material: "ss", materialText: "Forged high-nitrogen stainless steel (HNSS), polished", sizeTable: "AVATAR NXT", sizeNote: "AVATAR NXT offset is not published; the SIGNATURE offset for the nearest size is used.", goodFor: ["osteoporosis / Dorr C bone", "age ≥ 75", "femoral neck fracture"], url: `${OV}avatar-nxt-stem/` },
  { id: "signature_lrs", name: "SIGNATURE LRS (revision)", part: "stem", design: "Long revision stem, 12–21 mm diameter, 200/245/275 mm", fixation: "uncemented", material: "ti", materialText: "Titanium alloy", revision: true, sizeTable: "SIGNATURE", sizeNote: "LRS lengths/diameters are in hip_revision_lrs.csv; drawing uses the SIGNATURE shape.", goodFor: ["revision with proximal bone loss", "periprosthetic fracture"], url: `${OV}signature-lrs-stem/` },
];

export const CUP_FAMILIES: Family[] = [
  { id: "signature_nx", name: "SIGNATURE NX cup", part: "cup", design: "3D-printed trabecular titanium (65–70% porosity, 650 µm pores); cluster-hole or multi-hole", fixation: "uncemented", material: "ti_porous", materialText: "Ti alloy trabecular shell + XLPE liner", bearing: "XLPE liner (neutral or 20° hooded)", sizeTable: "SIGNATURE cup (porous Ti) + XLPE liner (neutral or 20deg hooded)", goodFor: ["primary THA with good bone", "multi-hole version for revision / defects"], url: `${OV}signature-nx-cup/` },
  { id: "signature_tps", name: "SIGNATURE TPS cup", part: "cup", design: "True hemisphere, sintered porous Ti coating, cluster holes", fixation: "uncemented", material: "ti_porous", materialText: "Ti shell, sintered porous coating + liner", bearing: "polyethylene liner", sizeTable: "SIGNATURE cup (porous Ti) + XLPE liner (neutral or 20deg hooded)", sizeNote: "TPS sizes are not listed separately; SIGNATURE cup sizes used.", goodFor: ["primary THA"], url: `${OV}signature-tps-cup/` },
  { id: "signature_duo", name: "SIGNATURE Duo (dual mobility)", part: "cup", design: "Dual mobility: head moves inside a mobile XLPE liner", fixation: "uncemented", material: "ti_porous", materialText: "Plasma-sprayed Ti shell + XLPE mobile liner", bearing: "dual mobility XLPE", dual: true, sizeTable: "SIGNATURE cup (porous Ti) + XLPE liner (neutral or 20deg hooded)", sizeNote: "Duo sizes are not published; SIGNATURE cup sizes used.", goodFor: ["high dislocation risk: age ≥ 75, neuromuscular disease, revision, alcohol use", "fracture neck of femur in active elderly"], url: `${OV}signature-duo/` },
  { id: "avatar_cup", name: "AVATAR cup", part: "cup", design: "Trabecular Ti shell + UHMWPE liner", fixation: "uncemented", material: "ti_porous", materialText: "Ti6Al4V trabecular + UHMWPE liner", bearing: "UHMWPE liner", sizeTable: "AVATAR cup (Ti6Al4V trabecular) + UHMWPE liner", goodFor: ["primary THA, smaller sockets (from 44 mm)"], url: `${OV}avatar-nx-stem/` },
  { id: "avatar_cemented", name: "AVATAR cemented cup", part: "cup", design: "All-poly, ribbed for cement, 15° hood, steel marker ring", fixation: "cemented", material: "pe", materialText: "UHMWPE with stainless-steel marker ring", bearing: "all-polyethylene", sizeTable: "AVATAR cup (Ti6Al4V trabecular) + UHMWPE liner", sizeNote: "Cemented cup sizes not published; AVATAR cup sizes used.", goodFor: ["very weak bone (osteoporosis)", "elderly, low demand"], url: `${OV}avatar-cemented-cup/` },
];

export const HEAD_FAMILIES: Family[] = [
  { id: "ceramic", name: "Ceramic head (BIOLOX delta)", part: "head", design: "28 / 32 / 36 mm; neck S −4, M 0, L +4", fixation: "either", material: "ceramic", materialText: "BIOLOX delta ceramic — lowest wear", goodFor: ["age < 70, active", "metal allergy"], watch: ["rare ceramic fracture; no 22.2 mm"], url: `${OV}ceramic-head/` },
  { id: "cocr_head", name: "CoCr head", part: "head", design: "22.2 / 28 / 32 / 36 mm; several neck lengths", fixation: "either", material: "cocr", materialText: "Polished CoCrMo", goodFor: ["elderly, lower demand", "22.2 mm needed for small cups"], watch: ["avoid with proven cobalt/nickel allergy"], url: `${OV}cocr-head/` },
];

/** True if the text mentions the pattern and the mention is not negated ("no metal allergy", "denies nickel allergy"). */
const mentions = (text: string, re: RegExp) => {
  const g = new RegExp(re.source, re.flags.includes("g") ? re.flags : re.flags + "g");
  for (const m of text.matchAll(g)) {
    const before = text.slice(Math.max(0, (m.index || 0) - 40), m.index || 0);
    if (!/\b(no|not|denies|denied|without|nil|negative for|never)\b[^.;,\n]*$/i.test(before)) return true;
  }
  return false;
};
const has = (c: PatientCase, re: RegExp) => (c.analysis?.risk_flags || []).some((f) => mentions(f.text, re)) || mentions(c.history_text || "", re);

export interface Pick {
  id: string;
  why: string[];
}

/** Rule-based pick, shown as the assistant's suggestion. The surgeon can choose any other family. */
export function pickKnee(c: PatientCase): Pick {
  const age = Number(c.age) || 0;
  const why: string[] = [];
  if (/revision/i.test(c.procedure || "")) return { id: "genius_evocon", why: ["revision knee: needs a constrained design with stems/augments"] };
  const allergy = has(c, /metal allerg|nickel|cobalt/i);
  const deform = (() => {
    const t = c.history_text || "";
    const m = t.match(/(\d{1,2})\s*(°|deg|degrees?)?\s*(of\s+)?(varus|valgus)/i);
    if (m) return Number(m[1]);
    const n = t.match(/(varus|valgus)\s*(deformity\s*)?(of\s*)?(\d{1,2})\s*(°|deg)/i); // "varus 18 degrees"
    return n ? Number(n[4]) : 0;
  })();
  const ra = has(c, /rheumatoid/i);
  const pcl = has(c, /pcl (tear|deficien|rupture)|posterior cruciate/i);
  const weak = has(c, /osteopor|osteopen/i);
  if (deform >= 15 || ra || pcl) {
    if (deform >= 15) why.push(`${deform}° deformity: PCL is often tight or released → posterior-stabilised`);
    if (ra) why.push("rheumatoid arthritis: PCL may fail later → posterior-stabilised");
    if (pcl) why.push("PCL damaged → posterior-stabilised");
    if (allergy) why.push("metal allergy → gold TiNbN coating");
    return { id: allergy ? "ouro_ps" : "genuin_ps", why };
  }
  if (age && age < 65 && !weak) {
    why.push(`age ${age}, no weak bone → cementless biological fixation may last longer`);
    return { id: "concor", why };
  }
  if (allergy) why.push("metal allergy → gold TiNbN coating (OURO)");
  why.push("PCL not reported damaged → cruciate-retaining");
  if (!allergy) why.push("gold-coated OURO is the hospital's standard cemented primary knee");
  return { id: "ouro_cr", why };
}

export function pickHip(c: PatientCase): { stem: Pick; cup: Pick; head: Pick } {
  const age = Number(c.age) || 0;
  const weak = has(c, /osteopor|osteopen|weak bone/i);
  const fracture = has(c, /(?<!periprosthetic\s)(?<!risk of\s)fracture/i); // a hip fracture now, not "risk of periprosthetic fracture"
  const revision = /revision/i.test(c.procedure || "");
  const allergy = has(c, /metal allerg|nickel|cobalt/i);
  const dislocRisk = age >= 75 || has(c, /parkinson|stroke|dementia|neuromuscular|alcohol/i) || revision;
  const stem: Pick = revision
    ? { id: "signature_lrs", why: ["revision: long stem bypasses weak proximal bone"] }
    : weak || age >= 75
      ? { id: "avatar_nxt", why: [weak ? "weak bone in the history → cemented stem grips better" : `age ${age} → cemented stem lowers fracture risk`] }
      : { id: "signature", why: ["good bone expected → uncemented HA-coated stem"] };
  const cup: Pick = dislocRisk
    ? { id: "signature_duo", why: [revision ? "revision → high dislocation risk" : age >= 75 ? `age ${age} → higher dislocation risk` : "condition in history raises dislocation risk", "dual mobility lowers dislocation"] }
    : weak && age >= 80
      ? { id: "avatar_cemented", why: ["very weak bone, low demand → cemented cup"] }
      : { id: "signature_nx", why: ["primary THA → porous titanium press-fit cup"] };
  if (fracture && !dislocRisk) cup.why.push("fracture case: check socket bone on X-ray");
  const head: Pick =
    allergy || (age && age < 70) ? { id: "ceramic", why: [allergy ? "metal allergy → ceramic head" : `age ${age} → ceramic for lowest wear`] } : { id: "cocr_head", why: [`age ${age || "unknown"} → CoCr head is standard`] };
  return { stem, cup, head };
}

export const byId = (list: Family[], id: string) => list.find((f) => f.id === id) || list[0];
