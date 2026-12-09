import React, { useState } from "react";
import { Box, CheckCircle2, FileImage, Layers, X } from "lucide-react";

interface Props {
  open: boolean;
  onClose: () => void;
}

const STEPS = [
  {
    icon: <FileImage className="h-5 w-5 text-primary" />,
    title: "1. Load or upload a 3D femur case",
    description:
      "Start with a precomputed biplanar X-ray or CT demo bundle, or drag and drop your own millimeter-scale .stl mesh.",
  },
  {
    icon: <Box className="h-5 w-5 text-accent" />,
    title: "2. Inspect 3D fit & exploded anatomy",
    description:
      "Use the Exploded View, Guided Tour, Clearance Heatmap, and Canal Cross-Section sliders to verify stem fit before surgery.",
  },
  {
    icon: <Layers className="h-5 w-5 text-primary" />,
    title: "3. Right-size kits & print pre-op summary",
    description:
      "Compare ±1 neighbour sizes, optimize hospital tray inventories, and export a one-page Pre-Op Summary Report.",
  },
];

export const OnboardingTour: React.FC<Props> = ({ open, onClose }) => {
  const [step, setStep] = useState(0);
  if (!open) return null;

  const current = STEPS[step];

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Welcome to OrthoPlan"
      className="no-print fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-md rounded-card border border-line bg-surface p-6 shadow-elevated"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between">
          <span className="rounded-full bg-primary-soft px-2.5 py-0.5 text-xs font-semibold text-primary">
            Quick tour · {step + 1} of {STEPS.length}
          </span>
          <button
            type="button"
            onClick={onClose}
            aria-label="Skip tour"
            className="rounded-lg p-1 text-ink-muted hover:bg-subtle hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="mb-3 flex h-10 w-10 items-center justify-center rounded-xl bg-subtle">{current.icon}</div>
        <h3 className="text-lg font-semibold text-ink">{current.title}</h3>
        <p className="mt-2 text-sm leading-relaxed text-ink-secondary">{current.description}</p>

        <div className="mt-6 flex items-center justify-between">
          <div className="flex gap-1.5">
            {STEPS.map((_, idx) => (
              <span
                key={idx}
                className={`h-1.5 rounded-full transition-all ${
                  idx === step ? "w-6 bg-primary" : "w-1.5 bg-line-strong"
                }`}
              />
            ))}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-3 py-1.5 text-xs font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
            >
              Skip
            </button>
            {step < STEPS.length - 1 ? (
              <button
                type="button"
                onClick={() => setStep((s) => s + 1)}
                className="rounded-lg bg-primary px-4 py-1.5 text-xs font-semibold text-white hover:bg-primary-hover"
              >
                Next
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-4 py-1.5 text-xs font-semibold text-white hover:bg-accent/90"
              >
                <CheckCircle2 className="h-3.5 w-3.5" /> Get started
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
