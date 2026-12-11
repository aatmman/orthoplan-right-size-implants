import type { FemurMeasurements } from "../types";

/** How the neck-shaft angle should be shown, given how it was measured (core/measure.py, ml/results_nsa.json). */
export function nsaInfo(m: FemurMeasurements): { text: string; note: string; ok: boolean } {
  const c = m.neck_shaft_angle_confidence;
  const v = `${m.neck_shaft_angle_deg.toFixed(0)}°`;
  const len = m.nsa_shaft_length_mm ? `${m.nsa_shaft_length_mm.toFixed(0)} mm` : "";
  if (c === "measured") return { text: v, note: `measured on ${len} of shaft · reference only, not used for sizing`, ok: true };
  // Short-shaft readings were wrong by 10-40° in validation, so they are not shown at all.
  if (c === "low_short_shaft") return { text: "—", note: `not measurable: only ${len} of straight shaft in view (needs 30 mm)`, ok: false };
  return { text: "—", note: "not measurable on this mesh", ok: false };
}
