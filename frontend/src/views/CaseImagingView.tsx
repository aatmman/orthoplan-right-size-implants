import React, { useState } from "react";
import { AlertTriangle, CheckCircle2, Database, ExternalLink, FileBox, Upload } from "lucide-react";
import type { CaseMeta } from "../types";

interface Props {
  cases: CaseMeta[];
  activeMeta: CaseMeta | null;
  onSelectCase: (caseId: string) => Promise<void>;
  onUploadStl: (file: File) => Promise<void>;
  onProceedToSimulator: () => void;
  loading: boolean;
}

const REAL_DATASETS = [
  {
    name: "naamiinepal/xrayto3D-benchmark (Biplanar DRR + Checkpoints)",
    type: "Biplanar AP+Lat X-ray → 3D",
    url: "https://github.com/naamiinepal/xrayto3D-benchmark",
    note: "Official benchmark repo with sample data, DRR generation pipeline, and trained weight links.",
  },
  {
    name: "Kaggle · Bone Fracture Multi-Region & UNIFESP Body Part X-Ray",
    type: "Real Hip / Femur Radiographs",
    url: "https://www.kaggle.com/datasets",
    note: "Search 'bone fracture multi region' or 'UNIFESP X-ray body part' to download real pelvis/hip X-rays.",
  },
  {
    name: "Mendeley Data · X-ray Images of the Hip Joints & Figshare PelviXNet",
    type: "Clinical Hip X-Rays",
    url: "https://data.mendeley.com/",
    note: "Search 'X-ray images of the hip joints' or 'PelviXNet' for peer-reviewed hip radiograph sets.",
  },
  {
    name: "Zenodo · TotalSegmentator CT (1,939) & MRI (1,200+) + TCIA PELVIC-REFERENCE",
    type: "3D CT / MRI Ground Truth",
    url: "https://zenodo.org/",
    note: "Search 'TotalSegmentator' on Zenodo or 'PELVIC-REFERENCE-DATA' on cancerimagingarchive.net.",
  },
];

export const CaseImagingView: React.FC<Props> = ({
  cases,
  activeMeta,
  onSelectCase,
  onUploadStl,
  onProceedToSimulator,
  loading,
}) => {
  const [apFile, setApFile] = useState<File | null>(null);
  const [latFile, setLatFile] = useState<File | null>(null);
  const [singleXrayError, setSingleXrayError] = useState<string | null>(null);

  const handleStlChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if ((apFile && !latFile) || (!apFile && latFile)) {
      setSingleXrayError("Single X-ray reconstruction is unsupported. Provide both AP and Lateral X-rays or a CT/MRI-derived STL.");
    } else {
      setSingleXrayError(null);
    }
    await onUploadStl(file);
  };

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded border border-amber-500/35 bg-amber-950/20 px-4 py-3 sm:flex-row sm:items-center sm:justify-between">
        <div className="flex items-start gap-2.5 text-xs text-amber-200">
          <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
          <div>
            <span className="font-semibold text-amber-300">Biplanar / Volumetric Imaging Guardrail: </span>
            3D bone reconstruction requires <strong>Biplanar X-rays (AP + Lateral)</strong> or <strong>CT/MRI</strong>.
            True 3D geometry cannot be reconstructed from a single X-ray view.
          </div>
        </div>
        <button
          onClick={onProceedToSimulator}
          className="shrink-0 rounded bg-sky-600 px-3 py-1.5 text-xs font-medium text-white hover:bg-sky-500"
        >
          Open 3D Pre-Op Simulator →
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        <div className="space-y-4 lg:col-span-7">
          <div className="rounded border border-slate-800 bg-[#111827] p-4">
            <div className="mb-3 flex items-center justify-between">
              <h2 className="text-sm font-semibold text-slate-100">Precomputed Offline Reconstruction Bundles</h2>
              <span className="rounded border border-amber-500/30 bg-amber-950/40 px-2 py-0.5 font-mono text-[10px] text-amber-300">
                SYNTHETIC / DEMO BUNDLES
              </span>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              {cases.map((c) => {
                const isSelected = activeMeta?.case_id === c.case_id;
                return (
                  <button
                    key={c.case_id}
                    disabled={loading}
                    onClick={() => onSelectCase(c.case_id)}
                    className={`rounded border p-3 text-left transition ${
                      isSelected
                        ? "border-sky-500 bg-sky-950/30"
                        : "border-slate-800 bg-[#0B101B] hover:border-slate-700"
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-xs font-semibold text-slate-100">{c.case_id}</span>
                      {isSelected && <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-sky-400" />}
                    </div>
                    <div className="mt-1.5 flex flex-wrap gap-1.5 font-mono text-[10px]">
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-sky-300">
                        {c.modality.toUpperCase()}
                      </span>
                      <span className="rounded bg-slate-800 px-1.5 py-0.5 text-slate-300">
                        {c.source_views.join(" + ")}
                      </span>
                    </div>
                    <div className="mt-2 truncate text-[11px] text-slate-400">{c.model_name}</div>
                  </button>
                );
              })}
            </div>
          </div>

          <div className="rounded border border-slate-800 bg-[#111827] p-4">
            <div className="mb-3 flex items-center gap-2">
              <Upload className="h-4 w-4 text-sky-400" />
              <h2 className="text-sm font-semibold text-slate-100">Upload Offline Notebook STL / Paired Radiographs</h2>
            </div>
            <p className="mb-3 text-xs text-slate-400">
              Run <code className="text-sky-300">notebooks/02_xray_biplanar_inference.ipynb</code> or{" "}
              <code className="text-sky-300">01_totalsegmentator_to_mesh.ipynb</code> on Kaggle/Colab GPU, then load the exported <code className="text-slate-200">.stl</code> here.
            </p>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block rounded border border-slate-800 bg-[#0B101B] p-2.5 text-xs">
                <span className="mb-1 block font-medium text-slate-300">AP Radiograph (Optional Preview)</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setApFile(f);
                    setSingleXrayError(
                      f && !latFile ? "AP uploaded without Lateral view. Both views are required for biplanar X-ray 3D." : null
                    );
                  }}
                  className="w-full text-[11px] text-slate-400 file:mr-2 file:rounded file:border-0 file:bg-slate-800 file:px-2 file:py-1 file:text-slate-200"
                />
              </label>
              <label className="block rounded border border-slate-800 bg-[#0B101B] p-2.5 text-xs">
                <span className="mb-1 block font-medium text-slate-300">Lateral Radiograph (Optional Preview)</span>
                <input
                  type="file"
                  accept="image/png,image/jpeg"
                  onChange={(e) => {
                    const f = e.target.files?.[0] || null;
                    setLatFile(f);
                    setSingleXrayError(
                      f && !apFile ? "Lateral uploaded without AP view. Both views are required for biplanar X-ray 3D." : null
                    );
                  }}
                  className="w-full text-[11px] text-slate-400 file:mr-2 file:rounded file:border-0 file:bg-slate-800 file:px-2 file:py-1 file:text-slate-200"
                />
              </label>
            </div>
            {singleXrayError && (
              <div className="mt-2 rounded border border-red-500/40 bg-red-950/30 px-3 py-2 text-xs text-red-300">
                {singleXrayError}
              </div>
            )}
            <label className="mt-3 flex cursor-pointer items-center justify-center gap-2 rounded border border-dashed border-slate-700 bg-[#0B101B] px-4 py-3 text-xs text-slate-300 hover:border-sky-500/60">
              <FileBox className="h-4 w-4 text-sky-400" />
              <span>Select 3D Femur Mesh (.stl in mm)</span>
              <input type="file" accept=".stl" onChange={handleStlChange} className="hidden" />
            </label>
          </div>
        </div>

        <div className="space-y-4 lg:col-span-5">
          <div className="rounded border border-slate-800 bg-[#111827] p-4">
            <h2 className="mb-3 text-sm font-semibold text-slate-100">Active Case Inspection</h2>
            {activeMeta ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-2.5 rounded border border-slate-800 bg-[#0B101B] p-3 text-xs sm:grid-cols-2">
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase text-slate-500">Case ID</div>
                    <div className="break-all font-mono text-slate-200">{activeMeta.case_id}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase text-slate-500">Modality</div>
                    <div className="font-mono text-sky-300">{activeMeta.modality}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase text-slate-500">Views / Source</div>
                    <div className="font-mono text-slate-200">{activeMeta.source_views.join(", ")}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-[10px] uppercase text-slate-500">Data Origin</div>
                    <div className="font-mono text-amber-300">
                      {activeMeta.is_synthetic ? "SYNTHETIC DEMO" : "USER UPLOAD"}
                    </div>
                  </div>
                </div>
                {activeMeta.has_ap_preview && (
                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="overflow-hidden rounded border border-slate-800 bg-[#070B12]">
                      <img
                        src="/api/precomputed-media/sample_xray_ap.png"
                        alt="Synthetic AP X-ray"
                        className="w-full object-contain"
                      />
                      <div className="border-t border-slate-800 px-2 py-1 font-mono text-[10px] text-slate-400">
                        AP View (Synthetic)
                      </div>
                    </div>
                    <div className="overflow-hidden rounded border border-slate-800 bg-[#070B12]">
                      <img
                        src="/api/precomputed-media/sample_xray_lat.png"
                        alt="Synthetic Lateral X-ray"
                        className="w-full object-contain"
                      />
                      <div className="border-t border-slate-800 px-2 py-1 font-mono text-[10px] text-slate-400">
                        Lateral View (Synthetic)
                      </div>
                    </div>
                  </div>
                )}
              </div>
            ) : (
              <div className="text-xs text-slate-400">Loading active case...</div>
            )}
          </div>

          <div className="rounded border border-slate-800 bg-[#111827] p-4">
            <div className="mb-2.5 flex items-center gap-2">
              <Database className="h-4 w-4 text-teal-400" />
              <h2 className="text-sm font-semibold text-slate-100">Where to Download Real Test X-Rays & CTs</h2>
            </div>
            <div className="space-y-2">
              {REAL_DATASETS.map((ds) => (
                <a
                  key={ds.name}
                  href={ds.url}
                  target="_blank"
                  rel="noreferrer"
                  className="block rounded border border-slate-800 bg-[#0B101B] p-2.5 hover:border-sky-500/50"
                >
                  <div className="flex items-center justify-between gap-2 text-xs font-medium text-sky-300">
                    <span>{ds.name}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                  </div>
                  <div className="mt-0.5 font-mono text-[10px] text-teal-400">{ds.type}</div>
                  <div className="mt-1 text-[11px] text-slate-400">{ds.note}</div>
                </a>
              ))}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
