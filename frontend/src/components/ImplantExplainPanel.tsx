import React from "react";
import { ChevronLeft, ChevronRight, Pause, Play, X } from "lucide-react";
import { Badge, Card } from "./ui";
import type { AnatomyPartId } from "./SurgicalViewport3D";
import type { CatalogItem, FemurMeasurements, SimulationResult } from "../types";

export const TOUR_STEPS: { id: AnatomyPartId; number: number; title: string }[] = [
  { id: "head", number: 1, title: "Modular Femoral Head" },
  { id: "neck", number: 2, title: "Neck & Trunnion" },
  { id: "stem", number: 3, title: "Tapered Femoral Stem" },
  { id: "bone", number: 4, title: "Patient Femur Cortex" },
  { id: "osteotomy", number: 5, title: "Osteotomy Resection Plane" },
];

interface Props {
  part: AnatomyPartId;
  catalogRow?: CatalogItem;
  measurements: FemurMeasurements;
  simulation: SimulationResult | null;
  tourActive: boolean;
  tourPlaying: boolean;
  onToggleTourPlay: () => void;
  onTourPrev: () => void;
  onTourNext: () => void;
  onClose: () => void;
}

export const ImplantExplainPanel: React.FC<Props> = ({
  part,
  catalogRow,
  measurements,
  simulation,
  tourActive,
  tourPlaying,
  onToggleTourPlay,
  onTourPrev,
  onTourNext,
  onClose,
}) => {
  const stepIndex = TOUR_STEPS.findIndex((s) => s.id === part);
  const stepNumber = stepIndex >= 0 ? TOUR_STEPS[stepIndex].number : 1;

  const content: Record<
    AnatomyPartId,
    {
      title: string;
      whatItIs: string;
      dimension: string;
      whyItMatters: string;
      plainLanguage: string;
    }
  > = {
    head: {
      title: "1 · Modular Femoral Head",
      whatItIs: "A smooth, spherical metal or ceramic ball that locks onto the stem's neck taper and articulates inside the hip socket.",
      dimension: `Catalog Head Ø ${catalogRow?.head_diameter_mm.toFixed(1) ?? "—"} mm (Patient native: ${measurements.head_diameter_mm.toFixed(1)} mm)`,
      whyItMatters: "Matching head diameter and center restores joint stability, range of motion, and natural leg length without impingement.",
      plainLanguage: "Think of this as the new 'ball' of the hip joint—picking the right size keeps the hip from feeling loose or popping out.",
    },
    neck: {
      title: "2 · Neck & Trunnion",
      whatItIs: "The angled bridge connecting the femoral stem inside the bone to the modular femoral head.",
      dimension: `Neck-shaft angle ${catalogRow?.neck_shaft_angle_deg.toFixed(1) ?? "—"}° · Offset ${catalogRow?.offset_mm.toFixed(1) ?? "—"} mm`,
      whyItMatters: "The angle and offset determine how much leverage the hip abductor muscles have and prevent the thigh bone from hitting the pelvis.",
      plainLanguage: "This angled neck sets how far out your leg sits from the pelvis so your hip muscles stay balanced when you walk.",
    },
    stem: {
      title: "3 · Tapered Femoral Stem",
      whatItIs: "The titanium wedge anchored inside the hollow marrow canal of the femur to transfer body weight safely.",
      dimension: `Length ${catalogRow?.stem_length_mm ?? "—"} mm · Canal width ${catalogRow?.canal_width_mm ?? "—"} mm · Fill ${simulation?.canal_fill_pct.toFixed(1) ?? "—"}%`,
      whyItMatters: "Too wide risks cracking the cortical bone; too narrow risks loosening or sinking over time. Target canal fill is 72%–95%.",
      plainLanguage: "This is the anchor that fits snugly inside your thigh bone—like choosing the exact right dowel size so it holds firm without splitting the wood.",
    },
    bone: {
      title: "4 · Patient Femur Cortex",
      whatItIs: "The dense outer shell of the patient's thigh bone surrounding the softer inner endosteal canal.",
      dimension: `Canal width ${measurements.canal_width_mm.toFixed(1)} mm · Outer Ø ${measurements.cortical_outer_diameter_mm.toFixed(1)} mm · Min wall ${simulation?.min_outer_wall_mm.toFixed(1) ?? "—"} mm`,
      whyItMatters: "Preserving at least 0.8 mm of endosteal clearance prevents cortical perforation and hoop-stress fractures during broaching.",
      plainLanguage: "This is the patient's own thigh bone. The planner checks how much healthy bone thickness remains around the implant.",
    },
    osteotomy: {
      title: "5 · Osteotomy Resection Plane",
      whatItIs: "The angled surgical cut line across the femoral neck where the worn native head is removed before broaching.",
      dimension: `~45° neck cut · Leg length Δ ${simulation ? `${simulation.leg_length_delta_mm >= 0 ? "+" : ""}${simulation.leg_length_delta_mm.toFixed(1)}` : "—"} mm`,
      whyItMatters: "Raising or lowering the cut by a few millimeters directly shifts how deep the stem seats and changes final leg length.",
      plainLanguage: "This marks the exact line where the surgeon trims off the damaged bone so the new implant sits at the right height.",
    },
  };

  const info = content[part];

  return (
    <Card className="border-primary/25 bg-gradient-to-br from-surface via-surface to-primary-soft/30 shadow-card-hover">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Badge tone="primary">
            {tourActive ? `Guided tour · Step ${stepNumber} of ${TOUR_STEPS.length}` : "Component inspector"}
          </Badge>
          <h3 className="text-lg font-semibold text-ink">{info.title}</h3>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close component explanation"
          className="rounded-lg p-1 text-ink-secondary hover:bg-subtle hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="grid gap-3 text-base sm:grid-cols-2">
        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-ink-secondary">
            <span className="flex h-4 w-4 items-center justify-center rounded bg-primary-soft text-primary">
              <span>i</span>
            </span>
            What it is
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-ink">{info.whatItIs}</p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-ink-secondary">
            <span className="flex h-4 w-4 items-center justify-center rounded bg-primary-soft text-primary">
              <span>=</span>
            </span>
            Current dimension
          </div>
          <p className="mt-1.5 font-mono text-sm font-semibold tabular-nums text-primary">{info.dimension}</p>
        </div>
        <div className="rounded-lg border border-line bg-surface p-3">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-ink-secondary">
            <span className="flex h-4 w-4 items-center justify-center rounded bg-primary-soft text-primary">
              <span>!</span>
            </span>
            Why it matters for sizing
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-ink">{info.whyItMatters}</p>
        </div>
        <div className="rounded-lg border border-accent/25 bg-accent-soft/50 p-3">
          <div className="flex items-center gap-1.5 text-sm font-semibold text-accent">
            <span className="flex h-4 w-4 items-center justify-center rounded bg-accent-soft text-accent">
              <span>A</span>
            </span>
            Plain-language note
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-ink">{info.plainLanguage}</p>
        </div>
      </div>

      {tourActive && (
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-line pt-3">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onTourPrev}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink hover:bg-subtle"
            >
              <ChevronLeft className="h-3.5 w-3.5" /> Back
            </button>
            <button
              type="button"
              onClick={onTourNext}
              className="inline-flex items-center gap-1.5 rounded-lg bg-primary px-3.5 py-2 text-sm font-medium text-white hover:bg-primary-hover"
            >
              Next <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>
          <button
            type="button"
            onClick={onToggleTourPlay}
            className="inline-flex items-center gap-1.5 rounded-lg border border-primary/25 bg-primary-soft px-3.5 py-2 text-sm font-medium text-primary hover:bg-primary hover:text-white"
          >
            {tourPlaying ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
            {tourPlaying ? "Pause tour" : "Auto-play"}
          </button>
        </div>
      )}
    </Card>
  );
};
