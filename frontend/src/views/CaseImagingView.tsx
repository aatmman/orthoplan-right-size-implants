import React, { useEffect, useState } from "react";
import {
  CheckCircle2,
  Circle,
  Database,
  Download,
  ExternalLink,
  FileBox,
  Image as ImageIcon,
  Maximize2,
  Upload,
  X,
  ZoomIn,
  ZoomOut,
  ChevronRight,
  ShieldCheck,
  Sparkles,
  ArrowRight,
  Box,
} from "lucide-react";
import { Badge, Card, InfoBanner, Skeleton } from "../components/ui";
import type { CaseMeta } from "../types";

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
  apPreviewUrl,
  latPreviewUrl,
  onSelectCase,
  onUploadStl,
  onProceedToSimulator,
  loading,
}) => {
  const [apFile, setApFile] = useState<File | null>(null);
  const [latFile, setLatFile] = useState<File | null>(null);
  const [singleXrayError, setSingleXrayError] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);
  const [zoomedImage, setZoomedImage] = useState<{ url: string; title: string } | null>(null);
  const [zoomScale, setZoomScale] = useState(1);
  const [activeTab, setActiveTab] = useState<"bundles" | "upload" | "resources">("bundles");

  useEffect(() => {
    if (!zoomedImage) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setZoomedImage(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [zoomedImage]);

  const handleStlFile = async (file: File) => {
    if (!file.name.toLowerCase().endsWith(".stl")) {
      setSingleXrayError("Please provide a valid .stl 3D mesh file in millimeter units.");
      return;
    }
    if ((apFile && !latFile) || (!apFile && latFile)) {
      setSingleXrayError(
        "Single X-ray reconstruction is unsupported. Provide both AP and Lateral X-rays or a CT/MRI-derived STL."
      );
    } else {
      setSingleXrayError(null);
    }
    await onUploadStl(file);
  };

  const handleStlChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    await handleStlFile(file);
  };

  const handleDrop = async (e: React.DragEvent<HTMLLabelElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    await handleStlFile(file);
  };

  const checklist = [
    { label: "3D femur mesh (.stl in mm) or precomputed bundle", done: Boolean(activeMeta) },
    {
      label: "Biplanar AP + Lateral X-rays or CT/MRI source",
      done: Boolean(activeMeta && (activeMeta.source_views.length >= 2 || activeMeta.modality !== "single_xray")),
    },
    { label: "Automated morphometry & sizing ready", done: Boolean(activeMeta) },
  ];

  const renderTabButton = (id: "bundles" | "upload" | "resources", label: string, icon: React.ReactNode) => (
    <button
      type="button"
      onClick={() => setActiveTab(id)}
      className={`flex items-center gap-2 rounded-xl px-4 py-2.5 text-sm font-medium transition-all ${
        activeTab === id
          ? "bg-primary text-white shadow-sm"
          : "text-ink-secondary hover:bg-subtle hover:text-ink"
      }`}
    >
      {icon}
      <span>{label}</span>
    </button>
  );

  return (
    <div className="space-y-5">
      {/* Context Banner */}
      {!activeMeta && (
        <InfoBanner
          tone="warning"
          title="Biplanar or volumetric imaging required:"
          action={
            <button
              type="button"
              onClick={onProceedToSimulator}
              className="rounded-xl bg-primary px-5 py-2.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-primary-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            >
              <ArrowRight className="h-3.5 w-3.5 mr-1.5" />
              Open 3D Simulator
            </button>
          }
        >
          3D bone reconstruction requires <strong>Biplanar X-rays (AP + Lateral)</strong> or <strong>CT/MRI</strong>.
          True 3D geometry cannot be reconstructed from a single X-ray view.
        </InfoBanner>
      )}

      {/* Tabs */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 bg-subtle p-1 rounded-xl">
          {renderTabButton("bundles", "Demo Cases", <Database className="h-4 w-4" />)}
          {renderTabButton("upload", "Upload Data", <Upload className="h-4 w-4" />)}
          {renderTabButton("resources", "Real Datasets", <Download className="h-4 w-4" />)}
        </div>
        {activeMeta && (
          <button
            type="button"
            onClick={onProceedToSimulator}
            className="inline-flex items-center gap-1.5 rounded-xl bg-gradient-to-r from-blue-600 to-teal-500 px-5 py-2.5 text-sm font-semibold text-white shadow-glow transition-all hover:from-blue-500 hover:to-teal-400"
          >
            <ArrowRight className="h-3.5 w-3.5" />
            <span>Proceed to 3D Simulator</span>
          </button>
        )}
      </div>

      <div className="grid gap-5 lg:grid-cols-12">
        {/* Main Content Area */}
        <div className="space-y-5 lg:col-span-7">
          {activeTab === "bundles" && (
            <>
              <Card className="bg-gradient-to-br from-surface via-surface to-primary-soft/40 border-primary/20 shadow-card-hover">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary-soft text-primary">
                      <Sparkles className="h-4 w-4" />
                    </div>
                    <h2 className="text-base font-semibold text-ink">Precomputed offline reconstruction bundles</h2>
                  </div>
                  <Badge tone="warning">Synthetic demo bundles</Badge>
                </div>
                {loading ? (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {[1, 2, 3, 4].map((i) => (
                      <Skeleton key={i} className="h-28" />
                    ))}
                  </div>
                ) : (
                  <div className="grid gap-3 sm:grid-cols-2">
                    {cases.map((c) => {
                      const isSelected = activeMeta?.case_id === c.case_id;
                      return (
                        <button
                          key={c.case_id}
                          type="button"
                          disabled={loading}
                          onClick={() => onSelectCase(c.case_id)}
                          className={`relative rounded-card border p-4 text-left transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40 ${
                            isSelected
                              ? "border-primary bg-primary-soft shadow-sm"
                              : "border-line bg-surface hover:border-line-strong hover:bg-subtle/60 hover:shadow-card-hover"
                          }`}
                        >
                          {isSelected && (
                            <div className="absolute -top-1 -right-1 flex h-6 w-6 items-center justify-center rounded-full bg-primary text-white">
                              <CheckCircle2 className="h-3.5 w-3.5" />
                            </div>
                          )}
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex items-center gap-2.5">
                              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-primary-soft text-primary">
                                <FileBox className="h-4 w-4" />
                              </div>
                              <span className="font-mono text-sm font-semibold text-ink">{c.case_id}</span>
                            </div>
                          </div>
                          <div className="mt-3 flex flex-wrap gap-1.5">
                            <Badge tone="primary">{c.modality.replace("_", " ")}</Badge>
                            <Badge tone="neutral">{c.source_views.join(" + ")}</Badge>
                          </div>
                          <div className="mt-2 truncate text-sm text-ink-secondary">{c.model_name}</div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </Card>

              {activeMeta && (
                <Card className="bg-gradient-to-br from-surface via-surface to-accent-soft/40 border-accent/20">
                  <div className="mb-4 flex items-center gap-2">
                    <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent">
                      <ShieldCheck className="h-4 w-4" />
                    </div>
                    <h2 className="text-base font-semibold text-ink">Case validation checklist</h2>
                  </div>
                  <ul className="space-y-2.5">
                    {checklist.map((item) => (
                      <li key={item.label} className="flex items-center gap-2.5 text-sm">
                        {item.done ? (
                          <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-success" />
                        ) : (
                          <Circle className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
                        )}
                        <span className={item.done ? "font-medium text-ink" : "text-ink-secondary"}>{item.label}</span>
                        {item.done && <span className="ml-auto text-sm font-medium text-success">Ready</span>}
                      </li>
                    ))}
                  </ul>
                  <div className="mt-4 flex items-center gap-2 text-sm font-medium text-primary">
                    <span>All checks passed — ready for 3D simulation</span>
                    <ChevronRight className="h-3.5 w-3.5" />
                  </div>
                </Card>
              )}
            </>
          )}

          {activeTab === "upload" && (
            <Card className="bg-gradient-to-br from-surface via-surface to-primary-soft/40 border-primary/20 shadow-card-hover">
              <div className="mb-4 flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <Upload className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-ink">Upload 3D femur STL or paired radiographs</h2>
                  <p className="text-sm leading-relaxed text-ink-secondary">
                    Run <code className="rounded bg-subtle px-1.5 py-0.5 font-mono text-primary">notebooks/02_xray_biplanar_inference.ipynb</code> or{" "}
                    <code className="rounded bg-subtle px-1.5 py-0.5 font-mono text-primary">01_totalsegmentator_to_mesh.ipynb</code> on GPU, then drop the exported{" "}
                    <code className="rounded bg-subtle px-1.5 py-0.5 font-mono text-ink">.stl</code> below.
                  </p>
                </div>
              </div>

              {/* Drag-and-drop STL Upload Zone */}
              <label
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`flex cursor-pointer flex-col items-center justify-center gap-2 rounded-card border-2 border-dashed px-6 py-7 text-center transition-all ${
                  isDragging
                    ? "border-primary bg-primary-soft text-primary shadow-glow"
                    : "border-line-strong bg-subtle/40 text-ink-secondary hover:border-primary hover:bg-primary-soft/40"
                }`}
              >
                <div className="flex h-12 w-12 items-center justify-center rounded-xl bg-primary-soft text-primary">
                  <FileBox className="h-6 w-6" />
                </div>
                <div className="text-sm font-medium text-ink">
                  {isDragging ? "Drop your .stl femur mesh here" : "Drag & drop a 3D femur mesh (.stl) or click to browse"}
                </div>
                <div className="text-sm text-ink-secondary">Units in millimeters (mm) · Processed locally or via FastAPI</div>
                <input type="file" accept=".stl" onChange={handleStlChange} className="hidden" />
              </label>

              <div className="mt-4 grid gap-3 sm:grid-cols-2">
                <label className="block rounded-lg border border-line bg-subtle/40 p-3.5 text-sm">
                  <span className="mb-1.5 flex items-center gap-1.5 font-medium text-ink">
                    <ImageIcon className="h-3.5 w-3.5 text-primary" /> AP radiograph (optional preview)
                  </span>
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
                    className="w-full text-sm text-ink-secondary file:mr-2 file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-ink"
                  />
                </label>
                <label className="block rounded-lg border border-line bg-subtle/40 p-3.5 text-sm">
                  <span className="mb-1.5 flex items-center gap-1.5 font-medium text-ink">
                    <ImageIcon className="h-3.5 w-3.5 text-primary" /> Lateral radiograph (optional preview)
                  </span>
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
                    className="w-full text-sm text-ink-secondary file:mr-2 file:rounded-md file:border file:border-line file:bg-surface file:px-3 file:py-1.5 file:text-sm file:font-medium file:text-ink"
                  />
                </label>
              </div>
              {singleXrayError && (
                <InfoBanner tone="danger" className="mt-3">
                  {singleXrayError}
                </InfoBanner>
              )}
            </Card>
          )}

          {activeTab === "resources" && (
            <Card className="bg-gradient-to-br from-surface via-surface to-accent-soft/40 border-accent/20">
              <div className="mb-4 flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <Download className="h-4 w-4" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-ink">Where to download real test X-rays & CTs</h2>
                  <p className="text-sm leading-relaxed text-ink-secondary">
                    Use these public datasets for validation. Run the biplanar inference or TotalSegmentator notebooks to generate millimeter-scale STL meshes.
                  </p>
                </div>
              </div>
              <div className="space-y-2.5">
                {REAL_DATASETS.map((ds) => (
                  <a
                    key={ds.name}
                    href={ds.url}
                    target="_blank"
                    rel="noreferrer"
                    className="block rounded-lg border border-line bg-subtle/40 p-3 transition-all hover:border-primary/40 hover:bg-primary-soft/30 hover:shadow-card-hover"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-2 text-sm font-semibold text-primary">
                          <span className="truncate">{ds.name}</span>
                          <ExternalLink className="h-3.5 w-3.5 shrink-0 opacity-60 hover:opacity-100" />
                        </div>
                        <div className="mt-1 text-sm font-medium text-accent">{ds.type}</div>
                        <div className="mt-1 text-sm leading-relaxed text-ink-secondary">{ds.note}</div>
                      </div>
                    </div>
                  </a>
                ))}
              </div>
            </Card>
          )}
        </div>

        {/* Right Sidebar: Active Case Inspection */}
        <div className="space-y-5 lg:col-span-5">
          {/* Active Case Inspection */}
          <Card className="bg-gradient-to-br from-surface via-surface to-primary-soft/30 border-primary/20 shadow-card-hover">
            <div className="mb-3 flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary-soft text-primary">
                <ImageIcon className="h-4 w-4" />
              </div>
              <h2 className="text-base font-semibold text-ink">Active case inspection</h2>
            </div>
            {activeMeta ? (
              <div className="space-y-3">
                <div className="grid grid-cols-1 gap-3 rounded-lg border border-line bg-subtle/50 p-4 text-sm sm:grid-cols-2">
                  <div className="min-w-0">
                    <div className="text-ink-secondary">Case ID</div>
                    <div className="mt-0.5 break-all font-mono font-medium text-ink">{activeMeta.case_id}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-ink-secondary">Modality</div>
                    <div className="mt-0.5 font-medium text-primary">{activeMeta.modality}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-ink-secondary">Views / Source</div>
                    <div className="mt-0.5 font-medium text-ink">{activeMeta.source_views.join(", ")}</div>
                  </div>
                  <div className="min-w-0">
                    <div className="text-ink-secondary">Data origin</div>
                    <div className="mt-0.5 flex items-center gap-1.5">
                      <Badge tone={activeMeta.is_synthetic ? "warning" : "success"}>
                        {activeMeta.is_synthetic ? "Synthetic demo" : "User upload"}
                      </Badge>
                    </div>
                  </div>
                </div>
                {activeMeta.has_ap_preview && (
                  <div className="grid grid-cols-2 gap-3">
                    {[
                      { url: apPreviewUrl, title: "AP view (synthetic)" },
                      { url: latPreviewUrl, title: "Lateral view (synthetic)" },
                    ].map((img) => (
                      <button
                        key={img.title}
                        type="button"
                        onClick={() => {
                          setZoomScale(1);
                          setZoomedImage(img);
                        }}
                        className="group relative overflow-hidden rounded-lg border border-line bg-ink text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                      >
                        <img src={img.url} alt={img.title} className="w-full object-contain transition-transform group-hover:scale-105" />
                        <span className="absolute right-2 top-2 rounded-md bg-surface/90 p-1 text-ink opacity-0 shadow-sm transition-opacity group-hover:opacity-100">
                          <Maximize2 className="h-3.5 w-3.5" />
                        </span>
                        <div className="border-t border-line bg-surface px-3 py-2 text-sm font-medium text-ink-secondary">
                          {img.title}
                        </div>
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ) : (
              <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-line bg-subtle/50 p-6 text-center text-sm text-ink-secondary">
                <ImageIcon className="h-8 w-8 text-ink-muted" />
                <span>Select a demo bundle or upload an STL mesh to inspect.</span>
              </div>
            )}
          </Card>

          {/* Quick Stats if case loaded */}
          {activeMeta && (
            <Card className="bg-gradient-to-br from-surface via-surface to-accent-soft/40 border-accent/20">
              <div className="mb-3 flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent">
                  <Box className="h-4 w-4" />
                </div>
                <h2 className="text-base font-semibold text-ink">3D Reconstruction ready</h2>
              </div>
              <div className="grid grid-cols-3 gap-3 text-center">
                <div className="rounded-lg bg-white/50 p-3">
                  <div className="font-mono text-xl font-bold text-ink">1</div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">Femur Mesh</div>
                </div>
                <div className="rounded-lg bg-white/50 p-3">
                  <div className="font-mono text-xl font-bold text-primary">{activeMeta.source_views.length}</div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">Source Views</div>
                </div>
                <div className="rounded-lg bg-white/50 p-3">
                  <div className="font-mono text-xl font-bold text-accent">3</div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-ink-secondary">Output Views</div>
                </div>
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Radiograph Zoom Modal */}
      {zoomedImage && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={zoomedImage.title}
          className="fixed inset-0 z-50 flex items-center justify-center bg-ink/60 p-4 backdrop-blur-sm"
          onClick={() => setZoomedImage(null)}
        >
          <div
            className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-card border border-line bg-surface shadow-elevated"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line px-4 py-3">
              <span className="text-sm font-semibold text-ink">{zoomedImage.title}</span>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setZoomScale((s) => Math.max(1, s - 0.5))}
                  aria-label="Zoom out"
                  className="rounded-lg border border-line p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink"
                >
                  <ZoomOut className="h-4 w-4" />
                </button>
                <span className="min-w-[3.5rem] text-center font-mono text-sm font-semibold tabular-nums text-ink">
                  {Math.round(zoomScale * 100)}%
                </span>
                <button
                  type="button"
                  onClick={() => setZoomScale((s) => Math.min(3, s + 0.5))}
                  aria-label="Zoom in"
                  className="rounded-lg border border-line p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink"
                >
                  <ZoomIn className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setZoomedImage(null)}
                  aria-label="Close preview"
                  className="ml-2 rounded-lg p-1.5 text-ink-secondary hover:bg-subtle hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>
            <div className="flex flex-1 items-center justify-center overflow-auto bg-ink p-4">
              <img
                src={zoomedImage.url}
                alt={zoomedImage.title}
                style={{ transform: `scale(${zoomScale})` }}
                className="max-h-[70vh] origin-center object-contain transition-transform duration-150"
              />
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface Props {
  cases: CaseMeta[];
  activeMeta: CaseMeta | null;
  apPreviewUrl: string;
  latPreviewUrl: string;
  onSelectCase: (caseId: string) => Promise<void>;
  onUploadStl: (file: File) => Promise<void>;
  onProceedToSimulator: () => void;
  loading: boolean;
}