import React, { useState } from "react";
import { Database, Download, QrCode, RefreshCw } from "lucide-react";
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
          label: "Sizes Shipped / Case",
          before: kitRec.sizes_shipped_before,
          after: kitRec.sizes_shipped_after,
          max: 32,
        },
        {
          label: "Idle Units / Case",
          before: kitRec.idle_units_per_case_before,
          after: kitRec.idle_units_per_case_after,
          max: 32,
        },
        {
          label: "Tray Trips / 10 Cases",
          before: Number(((kitRec.transport_trips_before / Math.max(1, kitRec.total_historical_cases)) * 10).toFixed(1)),
          after: Number(((kitRec.transport_trips_after / Math.max(1, kitRec.total_historical_cases)) * 10).toFixed(1)),
          max: 32,
        },
        {
          label: "Re-sterilisations / Case",
          before: Number((kitRec.sizes_shipped_before - 2.5).toFixed(1)),
          after: Number(Math.max(0, kitRec.sizes_shipped_after - 2.5).toFixed(1)),
          max: 32,
        },
      ]
    : [];

  return (
    <div className="space-y-5">
      <div className="flex flex-col gap-3 rounded border border-slate-800 bg-[#111827] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-sm font-semibold text-slate-100">Hospital Kit Optimization & Closed-Loop Traceability</h2>
            <span className="rounded border border-amber-500/30 bg-amber-950/40 px-2 py-0.5 font-mono text-[10px] text-amber-300">
              SYNTHETIC HOSPITAL HISTORY
            </span>
          </div>
          <div className="mt-1 text-xs text-slate-400">
            Smallest size set covering ≥95% historical demand + ±1 safety margin vs. standard 30-size shipment.
          </div>
        </div>
        <select
          value={selectedHospital}
          onChange={(e) => onSelectHospital(e.target.value)}
          className="rounded border border-slate-700 bg-[#0B101B] px-3 py-2 text-xs text-slate-100"
        >
          {hospitals.map((h) => (
            <option key={h} value={h}>
              {h} (Synthetic)
            </option>
          ))}
        </select>
      </div>

      {kitRec && (
        <>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded border border-slate-800 bg-[#111827] p-3.5">
              <div className="text-[11px] text-slate-400">Sizes Shipped / Case</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-teal-300">
                {kitRec.sizes_shipped_after} <span className="text-xs text-slate-400">vs {kitRec.sizes_shipped_before}</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-teal-400">-{kitRec.size_reduction_pct}% tray footprint</div>
            </div>
            <div className="rounded border border-slate-800 bg-[#111827] p-3.5">
              <div className="text-[11px] text-slate-400">Idle Units / Case</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-sky-300">
                {kitRec.idle_units_per_case_after.toFixed(1)}{" "}
                <span className="text-xs text-slate-400">vs {kitRec.idle_units_per_case_before.toFixed(1)}</span>
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-400">Less tied-up working capital</div>
            </div>
            <div className="rounded border border-slate-800 bg-[#111827] p-3.5">
              <div className="text-[11px] text-slate-400">Transport Trips Saved</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-slate-100">
                {kitRec.transport_trips_saved}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                {kitRec.transport_trips_after} vs {kitRec.transport_trips_before} tray trips
              </div>
            </div>
            <div className="rounded border border-slate-800 bg-[#111827] p-3.5">
              <div className="text-[11px] text-slate-400">Re-sterilisations Saved</div>
              <div className="mt-1 font-mono text-xl font-semibold tabular-nums text-teal-300">
                {kitRec.resterilisations_saved_total}
              </div>
              <div className="mt-0.5 font-mono text-[11px] text-slate-400">
                {kitRec.resterilisations_saved_per_case} cycles saved / case
              </div>
            </div>
          </div>

          <div className="grid gap-5 lg:grid-cols-12">
            <div className="rounded border border-slate-800 bg-[#111827] p-4 lg:col-span-7">
              <div className="mb-3 flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-100">Before vs. After Operational Reduction</h3>
                <span className="font-mono text-[11px] text-teal-300">
                  Coverage: {(kitRec.core_coverage_achieved * 100).toFixed(1)}% core →{" "}
                  {(kitRec.buffered_coverage_achieved * 100).toFixed(1)}% buffered
                </span>
              </div>
              <div className="space-y-3.5">
                {bars.map((b) => (
                  <div key={b.label} className="space-y-1 text-xs">
                    <div className="flex justify-between font-mono text-[11px]">
                      <span className="text-slate-300">{b.label}</span>
                      <span className="text-slate-400">
                        {b.before} → <span className="font-semibold text-teal-300">{b.after}</span>
                      </span>
                    </div>
                    <div className="space-y-1">
                      <div className="h-2 w-full rounded bg-slate-800">
                        <div
                          className="h-2 rounded bg-slate-500"
                          style={{ width: `${Math.min(100, (b.before / b.max) * 100)}%` }}
                        />
                      </div>
                      <div className="h-2 w-full rounded bg-slate-800">
                        <div
                          className="h-2 rounded bg-teal-500"
                          style={{ width: `${Math.min(100, (b.after / b.max) * 100)}%` }}
                        />
                      </div>
                    </div>
                  </div>
                ))}
              </div>
              <div className="mt-4 border-t border-slate-800 pt-3">
                <div className="mb-1.5 text-xs font-medium text-slate-300">Recommended Kit Manifest</div>
                <div className="flex flex-wrap gap-1.5 font-mono text-xs">
                  {kitRec.recommended_sizes.map((s) => (
                    <span
                      key={s}
                      className={`rounded border px-2 py-0.5 ${
                        prediction.margin_sizes.includes(s)
                          ? "border-sky-500 bg-sky-950/50 text-sky-300"
                          : "border-slate-700 bg-[#0B101B] text-slate-200"
                      }`}
                    >
                      S{String(s).padStart(2, "0")}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <div className="rounded border border-slate-800 bg-[#111827] p-4 lg:col-span-5">
              <div className="mb-3 flex items-center gap-2">
                <QrCode className="h-4 w-4 text-sky-400" />
                <h3 className="text-sm font-semibold text-slate-100">Sterile Tray QR Traceability Tag</h3>
              </div>
              {qrDataUrl && (
                <div className="flex flex-col items-center gap-3 rounded border border-slate-800 bg-[#0B101B] p-4">
                  <img src={qrDataUrl} alt="Hospital Kit QR Code" className="h-40 w-40 rounded bg-white p-1" />
                  <div className="text-center font-mono text-[11px] text-slate-400">
                    {selectedHospital} · {kitRec.recommended_sizes.length} Sizes
                  </div>
                  <a
                    href={qrDataUrl}
                    download={`kit_qr_${selectedHospital.toLowerCase().replace(/\s+/g, "_")}.png`}
                    className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#172033] px-3 py-1.5 text-xs text-slate-200 hover:border-sky-500"
                  >
                    <Download className="h-3.5 w-3.5" /> Download QR Tag PNG
                  </a>
                </div>
              )}
            </div>
          </div>
        </>
      )}

      {/* Event Logger & Closed-Loop Re-run */}
      <div className="rounded border border-slate-800 bg-[#111827] p-4">
        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h3 className="text-sm font-semibold text-slate-100">SQLite / Postgres-Compatible Implant Event Ledger</h3>
            <div className="font-mono text-[11px] text-slate-400">
              Engine: {dbHealth?.engine || "SQLite WAL"} · Total logged events: {dbHealth?.tracking_events ?? events.length}
            </div>
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => onToggleLiveEvents(!includeLiveEvents)}
              className={`inline-flex items-center gap-1.5 rounded border px-3 py-1.5 text-xs font-medium ${
                includeLiveEvents
                  ? "border-teal-500 bg-teal-950/60 text-teal-300"
                  : "border-sky-500/60 bg-sky-600 text-white hover:bg-sky-500"
              }`}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              {includeLiveEvents
                ? `Live Re-run Active (${liveEventsCount} used events)`
                : "Re-run Kit Recommendation with Live Events"}
            </button>
            <button
              onClick={() => setShowSchema(!showSchema)}
              className="inline-flex items-center gap-1.5 rounded border border-slate-700 bg-[#0B101B] px-3 py-1.5 text-xs text-slate-300 hover:border-slate-500"
            >
              <Database className="h-3.5 w-3.5 text-sky-400" />
              {showSchema ? "Hide" : "View"} Production DB Schema
            </button>
          </div>
        </div>

        {showSchema && (
          <div className="mb-4 rounded border border-slate-800 bg-[#070B12] p-3 font-mono text-[11px] text-slate-300">
            <div className="mb-1 text-sky-300">
              PostgreSQL Production Target (backend/schema.postgres.sql) ↔ Local SQLite WAL (node:sqlite)
            </div>
            <div className="text-slate-400">
              Tables: <code>cases</code> (STL object key, SHA-256, JSONB measurements) →{" "}
              <code>preop_simulations</code> (FK case_id, stem size, VV/anteversion, clearances, surgeon_approved) &{" "}
              <code>implant_events</code> (append-only issued/used/returned ledger indexed by hospital & timestamp).
            </div>
          </div>
        )}

        <form onSubmit={handleSubmit} className="mb-4 grid gap-2.5 sm:grid-cols-5">
          <input
            value={evCase}
            onChange={(e) => setEvCase(e.target.value)}
            placeholder="Case ID"
            className="rounded border border-slate-700 bg-[#0B101B] px-2.5 py-2 font-mono text-xs text-slate-100"
            required
          />
          <input
            type="number"
            min={1}
            max={30}
            value={evSize}
            onChange={(e) => setEvSize(Number(e.target.value))}
            className="rounded border border-slate-700 bg-[#0B101B] px-2.5 py-2 font-mono text-xs text-slate-100"
            required
          />
          <select
            value={evType}
            onChange={(e) => setEvType(e.target.value as "issued" | "used" | "returned")}
            className="rounded border border-slate-700 bg-[#0B101B] px-2.5 py-2 font-mono text-xs text-slate-100"
          >
            <option value="issued">issued</option>
            <option value="used">used</option>
            <option value="returned">returned</option>
          </select>
          <input
            value={evNotes}
            onChange={(e) => setEvNotes(e.target.value)}
            placeholder="Notes"
            className="rounded border border-slate-700 bg-[#0B101B] px-2.5 py-2 text-xs text-slate-100"
          />
          <button
            type="submit"
            disabled={submitting}
            className="rounded bg-sky-600 px-3 py-2 text-xs font-semibold text-white hover:bg-sky-500 disabled:opacity-50"
          >
            {submitting ? "Logging..." : "Log Event"}
          </button>
        </form>

        <div className="max-h-56 overflow-auto">
          <table className="w-full text-left font-mono text-xs">
            <thead className="sticky top-0 bg-[#0B101B] text-[11px] text-slate-400">
              <tr>
                <th className="px-2.5 py-2">Timestamp</th>
                <th className="px-2.5 py-2">Case ID</th>
                <th className="px-2.5 py-2">Size</th>
                <th className="px-2.5 py-2">Event</th>
                <th className="px-2.5 py-2">Notes</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {events.length === 0 ? (
                <tr>
                  <td colSpan={5} className="px-2.5 py-4 text-center text-slate-500">
                    No events logged yet for {selectedHospital}.
                  </td>
                </tr>
              ) : (
                events.map((ev) => (
                  <tr key={ev.id} className="text-slate-300">
                    <td className="px-2.5 py-1.5 text-slate-400">{ev.timestamp}</td>
                    <td className="px-2.5 py-1.5">{ev.case_id}</td>
                    <td className="px-2.5 py-1.5">Size {String(ev.implant_size).padStart(2, "0")}</td>
                    <td className="px-2.5 py-1.5">
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                          ev.event_type === "used"
                            ? "bg-teal-950 text-teal-300"
                            : ev.event_type === "returned"
                              ? "bg-slate-800 text-slate-300"
                              : "bg-sky-950 text-sky-300"
                        }`}
                      >
                        {ev.event_type}
                      </span>
                    </td>
                    <td className="px-2.5 py-1.5 font-sans text-slate-400">{ev.notes}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
};

