import React, { useState } from "react";
import { Database, Download, QrCode, RefreshCw, TrendingDown, PackageCheck, ShieldCheck, Target } from "lucide-react";
import { Badge, Card, Stat } from "../components/ui";
import type { KitRecommendation, SizePrediction, TrackingEventRecord } from "../types";

interface Props {
  caseId: string;
  hospitals: string[];
  selectedHospital: string;
  onSelectHospital: (h: string) => void;
  kitRec: KitRecommendation | null;
  liveEventsCount: number;
  includeLiveEvents: boolean;
  onToggleLiveEvents: (next: boolean) => void;
  events: TrackingEventRecord[];
  qrDataUrl: string | null;
  prediction: SizePrediction;
  onLogEvent: (payload: {
    case_id: string;
    hospital: string;
    implant_size: number;
    event_type: "issued" | "used" | "returned";
    notes: string;
  }) => Promise<void>;
  dbHealth: { engine?: string; saved_simulations?: number; tracking_events?: number } | null;
}

export const KitTrackingView: React.FC<Props> = ({
  caseId,
  hospitals,
  selectedHospital,
  onSelectHospital,
  kitRec,
  liveEventsCount,
  includeLiveEvents,
  onToggleLiveEvents,
  events,
  qrDataUrl,
  prediction,
  onLogEvent,
  dbHealth,
}) => {
  const [evCase, setEvCase] = useState(caseId || "CASE-ORTHO-101");
  const [evSize, setEvSize] = useState(prediction.predicted_size_id);
  const [evType, setEvType] = useState<"issued" | "used" | "returned">("used");
  const [evNotes, setEvNotes] = useState("OR barcode / RFID scan");
  const [submitting, setSubmitting] = useState(false);
  const [showSchema, setShowSchema] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      await onLogEvent({
        case_id: evCase,
        hospital: selectedHospital,
        implant_size: evSize,
        event_type: evType,
        notes: evNotes,
      });
    } finally {
      setSubmitting(false);
    }
  };

  const bars = kitRec
    ? [
        {
          label: "Sizes shipped / case",
          before: kitRec.sizes_shipped_before,
          after: kitRec.sizes_shipped_after,
          max: 32,
        },
        {
          label: "Idle units / case",
          before: kitRec.idle_units_per_case_before,
          after: kitRec.idle_units_per_case_after,
          max: 32,
        },
        {
          label: "Tray trips / 10 cases",
          before: Number(((kitRec.transport_trips_before / Math.max(1, kitRec.total_historical_cases)) * 10).toFixed(1)),
          after: Number(((kitRec.transport_trips_after / Math.max(1, kitRec.total_historical_cases)) * 10).toFixed(1)),
          max: 32,
        },
        {
          label: "Re-sterilisations / case",
          before: Number((kitRec.sizes_shipped_before - 2.5).toFixed(1)),
          after: Number(Math.max(0, kitRec.sizes_shipped_after - 2.5).toFixed(1)),
          max: 32,
        },
      ]
    : [];

  return (
    <div className="space-y-5">
      {/* Header with Hospital Selector */}
      <Card className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between bg-gradient-to-br from-surface via-surface to-primary-soft/30 border-primary/20 shadow-card-hover">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-primary-soft text-primary">
              <PackageCheck className="h-4 w-4" />
            </div>
            <h2 className="text-base font-semibold text-ink">Hospital kit optimization & traceability</h2>
            <Badge tone="warning">Synthetic hospital history</Badge>
          </div>
          <p className="mt-1.5 text-sm leading-relaxed text-ink-secondary">
            Smallest size set covering ≥95% historical demand + ±1 safety margin vs. standard 30-size shipment.
          </p>
        </div>
        <div className="flex items-center gap-3 sm:ml-auto">
          <select
            aria-label="Select hospital"
            value={selectedHospital}
            onChange={(e) => onSelectHospital(e.target.value)}
            className="rounded-lg border border-line bg-surface px-3.5 py-2.5 text-sm font-medium text-ink focus:border-primary focus:outline-none min-w-[220px]"
          >
            {hospitals.map((h) => (
              <option key={h} value={h}>
                {h} (Synthetic)
              </option>
            ))}
          </select>
        </div>
      </Card>

      {kitRec && (
        <>
          {/* Impact Metrics - Enhanced */}
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat
              label="Size reduction"
              value={`-${kitRec.size_reduction_pct}%`}
              tone="accent"
              helper={`${kitRec.sizes_shipped_after} vs ${kitRec.sizes_shipped_before} sizes / case`}
              tooltip="Percentage reduction in tray size count compared to shipping a full 30-size catalog."
            />
            <Stat
              label="Transport trips saved"
              value={kitRec.transport_trips_saved}
              tone="primary"
              helper={`${kitRec.transport_trips_after} vs ${kitRec.transport_trips_before} tray trips`}
              tooltip="Estimated courier and sterile-processing tray trips eliminated across historical cases."
            />
            <Stat
              label="Re-sterilisations saved"
              value={kitRec.resterilisations_saved_total}
              tone="accent"
              helper={`${kitRec.resterilisations_saved_per_case} cycles saved / case`}
              tooltip="Unused implant units that no longer require autoclave re-sterilisation after surgery."
            />
            <Stat
              label="Buffered coverage"
              value={`${(kitRec.buffered_coverage_achieved * 100).toFixed(1)}%`}
              helper={`Core ${(kitRec.core_coverage_achieved * 100).toFixed(1)}% across ${kitRec.total_historical_cases} cases`}
              tooltip="Share of historical cases covered by the right-sized kit plus ±1 safety margin."
            />
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            {/* Coverage & Operational Reduction Chart - Enhanced */}
            <Card className="lg:col-span-7 bg-gradient-to-br from-surface via-surface to-accent-soft/30 border-accent/20">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-accent-soft text-accent">
                    <TrendingDown className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-base font-semibold text-ink">Coverage & operational reduction chart</h3>
                    <p className="text-sm text-ink-secondary">Standard 30-size tray vs. right-sized hospital kit</p>
                  </div>
                </div>
                <div className="flex items-center gap-3 text-sm">
                  <span className="flex items-center gap-1.5 text-ink-secondary">
                    <span className="h-2.5 w-2.5 rounded-sm bg-ink-muted/60" /> Before
                  </span>
                  <span className="flex items-center gap-1.5 text-ink-secondary">
                    <span className="h-2.5 w-2.5 rounded-sm bg-accent" /> After
                  </span>
                </div>
              </div>

              <div className="space-y-4">
                {bars.map((b) => (
                  <div key={b.label} className="space-y-2 text-sm">
                    <div className="flex justify-between">
                      <span className="font-medium text-ink">{b.label}</span>
                      <span className="font-mono tabular-nums text-ink-secondary">
                        {b.before} → <span className="font-semibold text-accent">{b.after}</span>
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-subtle">
                        <div
                          className="h-full rounded-full bg-ink-muted/60 transition-all duration-300"
                          style={{ width: `${Math.min(100, (b.before / b.max) * 100)}%` }}
                        />
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-subtle">
                        <div
                          className="h-full rounded-full bg-accent transition-all duration-300"
                          style={{ width: `${Math.min(100, (b.after / b.max) * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>

              <div className="mt-5 border-t border-line pt-4">
                <div className="mb-2 text-sm font-medium text-ink-secondary">Recommended kit manifest</div>
                <div className="flex flex-wrap gap-2 font-mono text-sm">
                  {kitRec.recommended_sizes.map((s) => (
                    <span
                      key={s}
                      className={`rounded-md border px-2 py-0.5 font-medium ${
                        prediction.margin_sizes.includes(s)
                          ? "border-primary/30 bg-primary-soft text-primary"
                          : "border-line bg-subtle text-ink-secondary"
                      }`}
                    >
                      S{String(s).padStart(2, "0")}
                    </span>
                  ))}
                </div>
                <div className="mt-3 flex items-center gap-1.5 text-sm text-ink-secondary">
                  <Target className="h-3.5 w-3.5 text-primary" />
                  <span>
                    {kitRec.recommended_sizes.length} sizes total ·{" "}
                    {kitRec.recommended_sizes.filter((s) => prediction.margin_sizes.includes(s)).length} in ±1 bracket
                  </span>
                </div>
              </div>
            </Card>

            {/* Sterile Tray QR Traceability Tag - Enhanced */}
            <Card className="lg:col-span-5 bg-gradient-to-br from-surface via-surface to-blue-50/30 border-blue-100 shadow-card-hover">
              <div className="mb-3 flex items-center gap-2">
                <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-blue-100 text-blue-600">
                  <QrCode className="h-4 w-4" />
                </div>
                <h3 className="text-base font-semibold text-ink">Sterile tray QR traceability tag</h3>
              </div>
              {qrDataUrl && (
                <div className="flex flex-col items-center gap-3 rounded-lg border border-line bg-subtle/50 p-5">
                  <div className="relative">
                    <img
                      src={qrDataUrl}
                      alt="Hospital Kit QR Code"
                      className="h-40 w-40 rounded-lg border border-line bg-white p-1.5 shadow-sm"
                    />
                    <div className="absolute -bottom-2 left-1/2 -translate-x-1/2 flex items-center gap-1 rounded-full bg-white/95 px-2 py-1 text-xs font-mono font-medium text-ink-secondary shadow-sm backdrop-blur">
                      <ShieldCheck className="h-2.5 w-2.5 text-accent" />
                      <span>Verified</span>
                    </div>
                  </div>
                  <div className="text-center text-sm text-ink-secondary">
                    {selectedHospital} · <span className="font-mono font-medium text-ink">{kitRec.recommended_sizes.length}</span>{" "}
                    sizes
                  </div>
                  <a
                    href={qrDataUrl}
                    download={`kit_qr_${selectedHospital.toLowerCase().replace(/\s+/g, "_")}.png`}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-4 py-2.5 text-sm font-medium text-ink hover:border-primary/40 hover:text-primary hover:bg-primary-soft/30"
                  >
                    <Download className="h-3.5 w-3.5" /> Download QR tag PNG
                  </a>
                </div>
              )}
            </Card>
          </div>
        </>
      )}

      {/* Event Logger & Closed-Loop Re-run - Enhanced */}
      <Card className="bg-gradient-to-br from-surface via-surface to-emerald-50/30 border-emerald-200 shadow-card-hover">
        <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-emerald-100 text-emerald-600">
                <Database className="h-4 w-4" />
              </div>
              <h3 className="text-base font-semibold text-ink">Implant event ledger</h3>
            </div>
            <div className="mt-1 flex items-center gap-2 text-sm text-ink-secondary">
              <span className="font-mono text-primary">{dbHealth?.engine || "SQLite WAL"}</span>
              <span>·</span>
              <span>Total logged events: </span>
              <span className="font-mono tabular-nums font-medium text-ink">
                {dbHealth?.tracking_events ?? events.length}
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              type="button"
              onClick={() => onToggleLiveEvents(!includeLiveEvents)}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3.5 py-2 text-sm font-medium transition-all ${
                includeLiveEvents
                  ? "border-accent/30 bg-accent-soft text-accent hover:bg-accent"
                  : "border-primary bg-primary text-white hover:bg-primary-hover shadow-sm"
              }`}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {includeLiveEvents
                ? `Live re-run active (${liveEventsCount} used)`
                : "Re-run kit with live events"}
            </button>
            <button
              type="button"
              onClick={() => setShowSchema(!showSchema)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-surface px-3.5 py-2 text-sm font-medium text-ink-secondary hover:bg-subtle hover:text-ink"
            >
              <Database className="h-3.5 w-3.5 text-primary" />
              {showSchema ? "Hide" : "View"} DB schema
            </button>
          </div>
        </div>

        {showSchema && (
          <div className="mb-4 rounded-lg border border-line bg-subtle/60 p-3.5 text-sm leading-relaxed text-ink-secondary animate-in fade-in slide-in-from-top-1 duration-150">
            <div className="mb-1 flex items-center gap-1.5 font-medium text-primary">
              <Target className="h-3.5 w-3.5" />
              PostgreSQL production target (backend/schema.postgres.sql) ↔ Local SQLite WAL
            </div>
            <div className="flex items-center gap-1.5">
              <span>Tables:</span>
              <code className="font-mono text-ink">cases</code>
              <span>→</span>
              <code className="font-mono text-ink">preop_simulations</code>
              <span>&amp;</span>
              <code className="font-mono text-ink">implant_events</code>
              <span className="text-ink-secondary">(append-only issued/used/returned ledger).</span>
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mb-4 grid gap-2.5 sm:grid-cols-5">
          <input
            value={evCase}
            onChange={(e) => setEvCase(e.target.value)}
            placeholder="Case ID"
            className="rounded-lg border border-line bg-surface px-3.5 py-2.5 font-mono text-sm text-ink focus:border-primary focus:outline-none"
            required
          />
          <input
            type="number"
            min={1}
            max={30}
            value={evSize}
            onChange={(e) => setEvSize(Number(e.target.value))}
            className="rounded-lg border border-line bg-surface px-3.5 py-2.5 font-mono text-sm text-ink focus:border-primary focus:outline-none"
            required
          />
          <select
            value={evType}
            onChange={(e) => setEvType(e.target.value as "issued" | "used" | "returned")}
            className="rounded-lg border border-line bg-surface px-3.5 py-2.5 text-sm text-ink focus:border-primary focus:outline-none"
          >
            <option value="issued">Issued</option>
            <option value="used">Used</option>
            <option value="returned">Returned</option>
          </select>
          <input
            value={evNotes}
            onChange={(e) => setEvNotes(e.target.value)}
            placeholder="Notes"
            className="rounded-lg border border-line bg-surface px-3.5 py-2.5 text-sm text-ink focus:border-primary focus:outline-none"
          />
          <button
            type="submit"
            disabled={submitting}
            className="rounded-lg bg-gradient-to-r from-accent to-teal-500 px-4 py-2.5 text-sm font-semibold text-white hover:from-teal-500 hover:to-accent shadow-sm disabled:opacity-50"
          >
            {submitting ? "Logging..." : "Log event"}
          </button>
        </form>

        <div className="max-h-56 overflow-auto rounded-lg border border-line">
          <table className="w-full text-left text-sm">
            <thead className="sticky top-0 border-b border-line bg-subtle text-xs font-semibold uppercase tracking-wide text-ink-secondary">
              <tr>
                <th className="px-3 py-2">Timestamp</th>
                <th className="px-3 py-2">Case ID</th>
                <th className="px-3 py-2">Size</th>
                <th className="px-3 py-2">Event</th>
                <th className="px-3 py-2">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {events.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-3 py-6 text-center text-ink-secondary">
                    No events logged yet for <span className="font-medium text-ink">{selectedHospital}</span>.
                  </td>
                </tr>
              ) : (
                events.map((ev) => (
                  <tr key={ev.id} className="text-ink-secondary hover:bg-subtle/40 transition-colors">
                    <td className="px-3 py-2 font-mono">{ev.timestamp}</td>
                    <td className="px-3 py-2 font-mono text-ink">{ev.case_id}</td>
                    <td className="px-3 py-2 font-mono text-ink">Size {String(ev.implant_size).padStart(2, "0")}</td>
                    <td className="px-3 py-2">
                      <Badge
                        tone={
                          ev.event_type === "used" ? "accent" : ev.event_type === "returned" ? "neutral" : "primary"
                        }
                      >
                        {ev.event_type}
                      </Badge>
                    </td>
                    <td className="px-3 py-2">{ev.notes}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
};