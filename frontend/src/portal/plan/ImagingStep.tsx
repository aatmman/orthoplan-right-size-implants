import React, { useRef, useState } from "react";
import { nsaInfo } from "../../utils/nsa";
import { AlertTriangle, CheckCircle2, FileBox, Maximize2, ScanLine, Upload, X } from "lucide-react";
import type { CaseMeta, FemurMeasurements } from "../../types";
import { cx } from "../ui";

interface Props {
  cases: CaseMeta[];
  activeMeta: CaseMeta | null;
  apUrl: string;
  latUrl: string;
  measurements: FemurMeasurements | null;
  loading: boolean;
  onSelectCase: (id: string) => void;
  onUploadStl: (file: File) => Promise<void>;
}

const modalityLabel = (m: string) => (m.includes("xray") ? "Biplanar X-ray" : m === "ct" ? "CT" : m === "mri" ? "MRI" : m.replace(/_/g, " "));

/** Step 1: choose the case and check the source imaging and the 3D reconstruction before measuring. */
export function ImagingStep({ cases, activeMeta, apUrl, latUrl, measurements, loading, onSelectCase, onUploadStl }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [zoom, setZoom] = useState<{ url: string; title: string } | null>(null);
  const [uploadErr, setUploadErr] = useState<string | null>(null);
  const isXray = activeMeta?.modality.includes("xray");
  const hasFilms = Boolean(isXray && activeMeta?.ap_preview && activeMeta?.lat_preview);

  const upload = async (f: File | undefined) => {
    if (!f) return;
    if (!f.name.toLowerCase().endsWith(".stl")) {
      setUploadErr("Upload a millimetre-scale .stl femur mesh reconstructed from biplanar X-rays (AP + lateral) or CT/MRI.");
      return;
    }
    setUploadErr(null);
    await onUploadStl(f);
  };

  const checks = activeMeta
    ? [
        { ok: true, label: "3D femur mesh loaded", detail: measurements ? `${measurements.quality.face_count.toLocaleString("en-IN")} faces` : "" },
        {
          ok: activeMeta.source_views.length >= 2 || !isXray,
          label: isXray ? "Two views (AP + lateral)" : "Volumetric source",
          detail: isXray ? activeMeta.source_views.join(" + ") : modalityLabel(activeMeta.modality),
        },
        { ok: Boolean(measurements?.quality.is_watertight), label: "Watertight surface", detail: measurements?.quality.is_watertight ? "" : "measurements may be less reliable" },
        { ok: activeMeta.units === "mm", label: "Millimetre scale", detail: activeMeta.units },
      ]
    : [];

  return (
    <div className="grid gap-6 xl:grid-cols-[320px_1fr]">
      <aside className="space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold text-ink">Cases</h2>
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => fileRef.current?.click()}>
            <Upload className="h-4 w-4" /> Upload STL
          </button>
          <input ref={fileRef} type="file" accept=".stl" className="hidden" onChange={(e) => upload(e.target.files?.[0])} />
        </div>
        {uploadErr && <div className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{uploadErr}</div>}
        {cases.map((c) => {
          const active = c.case_id === activeMeta?.case_id;
          return (
            <button
              key={c.case_id}
              type="button"
              onClick={() => onSelectCase(c.case_id)}
              className={cx(
                "w-full rounded-xl border bg-white px-4 py-3.5 text-left transition",
                active ? "border-primary ring-2 ring-primary/15" : "border-[#E6E9F0] hover:border-primary/30"
              )}
            >
              <div className="flex items-start justify-between gap-2">
                <span className="break-all font-mono text-[12.5px] font-semibold text-ink">{c.case_id}</span>
                {active && <CheckCircle2 className="h-4 w-4 shrink-0 text-primary" />}
              </div>
              <div className="mt-1.5 flex flex-wrap items-center gap-1.5 text-xs">
                <span className="rounded bg-[#EFF3FA] px-1.5 py-0.5 font-medium text-primary">{modalityLabel(c.modality)}</span>
                {c.is_synthetic && <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-600">synthetic</span>}
              </div>
              <div className="mt-1.5 truncate text-xs text-ink-muted">{c.model_name}</div>
            </button>
          );
        })}
        <p className="px-1 text-xs leading-relaxed text-ink-muted">
          3D reconstruction needs two X-ray views (AP + lateral) or a CT/MRI scan. A single X-ray is not enough.
        </p>
      </aside>

      <section className="min-w-0 space-y-6">
        {!activeMeta ? (
          <div className="rounded-xl border border-dashed border-line bg-white py-24 text-center text-sm text-ink-secondary">{loading ? "Loading case…" : "Choose a case or upload an STL."}</div>
        ) : (
          <>
            <div className="rounded-xl border border-[#E6E9F0] bg-white p-5">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="text-xs font-medium uppercase tracking-[0.06em] text-ink-muted">Active case</div>
                  <div className="mt-1 font-mono text-lg font-semibold text-ink">{activeMeta.case_id}</div>
                  <div className="mt-1 text-sm text-ink-secondary">
                    {modalityLabel(activeMeta.modality)} · {activeMeta.model_name}
                  </div>
                </div>
                <div className="flex flex-wrap gap-x-8 gap-y-2 text-sm">
                  {checks.map((c) => (
                    <div key={c.label} className="flex items-start gap-2">
                      {c.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 text-success" /> : <AlertTriangle className="mt-0.5 h-4 w-4 text-warning" />}
                      <div>
                        <div className="font-medium text-ink">{c.label}</div>
                        {c.detail && <div className="text-xs text-ink-muted">{c.detail}</div>}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
              {activeMeta.notes && <p className="mt-4 border-t border-[#EEF0F4] pt-3 text-xs leading-relaxed text-ink-muted">{activeMeta.notes}</p>}
            </div>

            {hasFilms ? (
              <div className="grid gap-4 md:grid-cols-2">
                {[
                  { url: apUrl, title: "AP view" },
                  { url: latUrl, title: "Lateral view" },
                ].map((f) => (
                  <figure key={f.title} className="group overflow-hidden rounded-xl border border-[#E6E9F0] bg-[#0B1020]">
                    <div className="flex items-center justify-between px-4 py-2.5 text-xs text-slate-300">
                      <span className="font-medium">{f.title}</span>
                      <button type="button" onClick={() => setZoom(f)} className="flex items-center gap-1 rounded px-1.5 py-0.5 hover:bg-white/10">
                        <Maximize2 className="h-3.5 w-3.5" /> Enlarge
                      </button>
                    </div>
                    <img src={f.url} alt={f.title} className="mx-auto max-h-[420px] w-full object-contain" />
                  </figure>
                ))}
              </div>
            ) : (
              <div className="flex items-center gap-4 rounded-xl border border-[#E6E9F0] bg-white px-5 py-8">
                {isXray ? <ScanLine className="h-8 w-8 text-ink-muted" /> : <FileBox className="h-8 w-8 text-ink-muted" />}
                <div className="text-sm text-ink-secondary">
                  {isXray
                    ? "This case has no stored radiograph previews."
                    : `Reconstructed from a ${modalityLabel(activeMeta.modality)} volume, so there are no radiographs to show. Review the 3D model in the templating step.`}
                </div>
              </div>
            )}

            {measurements && (
              <div className="grid gap-4 sm:grid-cols-3">
                <Metric label="Femoral head diameter" value={`${measurements.head_diameter_mm.toFixed(1)} mm`} note={`sphere fit RMSE ${measurements.sphere_fit_rmse_mm.toFixed(2)} mm`} />
                <Metric label="Canal width" value={`${measurements.canal_width_mm.toFixed(1)} mm`} note="isthmus, endosteal" />
                <Metric label="Neck-shaft angle" value={nsaInfo(measurements).text} note={nsaInfo(measurements).note} warn={!nsaInfo(measurements).ok} />
              </div>
            )}
          </>
        )}
      </section>

      {zoom && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-6" onClick={() => setZoom(null)}>
          <button type="button" className="absolute right-5 top-5 rounded-full bg-white/10 p-2 text-white hover:bg-white/20" aria-label="Close">
            <X className="h-5 w-5" />
          </button>
          <img src={zoom.url} alt={zoom.title} className="max-h-full max-w-full object-contain" />
        </div>
      )}
    </div>
  );
}

function Metric({ label, value, note, warn }: { label: string; value: string; note: string; warn?: boolean }) {
  return (
    <div className="rounded-xl border border-[#E6E9F0] bg-white px-5 py-4">
      <div className="text-[13px] font-medium text-ink-secondary">{label}</div>
      <div className={cx("mt-1 font-display text-2xl font-semibold tabular-nums", warn ? "text-ink-muted" : "text-ink")}>{value}</div>
      <div className={cx("mt-1 text-xs", warn ? "text-warning" : "text-ink-muted")}>{note}</div>
    </div>
  );
}
