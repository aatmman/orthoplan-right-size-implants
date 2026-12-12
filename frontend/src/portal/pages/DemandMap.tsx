import React, { useEffect, useMemo, useRef, useState } from "react";
import L from "leaflet";
import "leaflet/dist/leaflet.css";
import { sizeNo, SIZE_IDS } from "../../utils/sizes";

export interface MapRow {
  key: string;
  label: string;
  sub: string;
  counts: number[];
  total: number;
  mean_size: number;
  core_sizes: number[];
  lat?: number | null;
  lng?: number | null;
}

const RAMP = ["#D5E1FD", "#AFC4FA", "#7F9CF2", "#4F72E3", "#2A4FC7", "#1C3A96"];
const colorFor = (t: number) => RAMP[Math.max(0, Math.min(RAMP.length - 1, Math.floor(t * RAMP.length)))];

/** Real map of India: one bubble per region / city / hospital. Size = implants, colour = how much of the chosen size. */
export function DemandMap({ rows, grain }: { rows: MapRow[]; grain: "region" | "city" | "hospital" }) {
  const el = useRef<HTMLDivElement>(null);
  const map = useRef<L.Map | null>(null);
  const layer = useRef<L.LayerGroup | null>(null);
  const [size, setSize] = useState<number | 0>(0); // 0 = all sizes

  useEffect(() => {
    if (!el.current || map.current) return;
    const m = L.map(el.current, { zoomControl: true, scrollWheelZoom: false, attributionControl: true }).setView([18.6, 77.5], 6);
    // OpenStreetMap standard tiles (free, attribution required); greyed with CSS to match the app
    L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
      attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> contributors',
      maxZoom: 12,
      className: "osm-grey",
    }).addTo(m);
    layer.current = L.layerGroup().addTo(m);
    map.current = m;
    return () => {
      m.remove();
      map.current = null;
    };
  }, []);

  const pts = useMemo(() => rows.filter((r) => r.lat != null && r.lng != null), [rows]);
  const maxVal = useMemo(() => Math.max(1, ...pts.map((r) => (size ? r.counts[size - 1] : r.total))), [pts, size]);
  const maxShare = useMemo(() => Math.max(0.01, ...pts.map((r) => (size ? r.counts[size - 1] / Math.max(1, r.total) : 0))), [pts, size]);

  useEffect(() => {
    const g = layer.current;
    if (!g || !map.current) return;
    g.clearLayers();
    const bounds: L.LatLngExpression[] = [];
    for (const r of pts) {
      const v = size ? r.counts[size - 1] : r.total;
      const share = size ? v / Math.max(1, r.total) : r.mean_size / 9;
      const t = size ? share / maxShare : (r.mean_size - 1) / 8;
      const radius = 8 + 26 * Math.sqrt(v / maxVal);
      const top = r.counts
        .map((c, i) => [c, i + 1])
        .sort((a, b) => b[0] - a[0])
        .slice(0, 3)
        .map(([c, s]) => `Size ${sizeNo(s)}: ${c}`)
        .join(" · ");
      const html = `<div style="font:12px system-ui;min-width:190px"><b>${r.label}</b>${r.sub ? `<div style="color:#64748b">${r.sub}</div>` : ""}
        <div style="margin-top:4px">${r.total} implants · avg size ${(r.mean_size - 1).toFixed(1)}</div>
        ${size ? `<div><b>Size ${sizeNo(size)}</b>: ${v} (${Math.round(share * 100)}% of this area)</div>` : ""}
        <div style="color:#475569">Most used — ${top}</div>
        <div style="color:#475569">80% of implants: sizes ${sizeNo(r.core_sizes[0])}–${sizeNo(r.core_sizes[r.core_sizes.length - 1])}</div></div>`;
      L.circleMarker([r.lat!, r.lng!], { radius, color: "#1E40AF", weight: 1.2, fillColor: colorFor(t), fillOpacity: 0.82 }).bindTooltip(html, { sticky: true }).addTo(g);
      if (grain !== "hospital")
        L.marker([r.lat!, r.lng!], { icon: L.divIcon({ className: "", html: `<div style="transform:translate(-50%,${radius + 4}px);font:600 11px system-ui;color:#0f172a;white-space:nowrap;text-shadow:0 0 3px #fff">${r.label}</div>` }), interactive: false }).addTo(g);
      bounds.push([r.lat!, r.lng!]);
    }
    if (bounds.length) map.current.fitBounds(L.latLngBounds(bounds), { padding: [50, 50], maxZoom: 7 });
  }, [pts, size, maxVal, maxShare, grain]);

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-1.5">
        <span className="mr-1 text-[12px] text-ink-secondary">Show:</span>
        <button onClick={() => setSize(0)} className={`rounded-md border px-2 py-1 text-[12px] ${size === 0 ? "border-[#1E40AF] bg-[#1E40AF] text-white" : "border-line text-ink-secondary hover:bg-[#F7F9FC]"}`}>
          All sizes
        </button>
        {SIZE_IDS.map((s) => (
          <button key={s} onClick={() => setSize(s)} className={`h-7 min-w-7 rounded-md border px-1.5 font-mono text-[12px] ${size === s ? "border-[#1E40AF] bg-[#1E40AF] text-white" : "border-line text-ink-secondary hover:bg-[#F7F9FC]"}`}>
            {sizeNo(s)}
          </button>
        ))}
      </div>
      <div className="relative overflow-hidden rounded-xl border border-line">
        <div ref={el} className="h-[440px] w-full" />
        <div className="pointer-events-none absolute bottom-3 left-3 z-[400] rounded-lg border border-white bg-white/90 px-3 py-2 text-[11px] text-ink-secondary shadow-sm">
          <div className="font-semibold text-ink">{size ? `Share of size ${sizeNo(size)}` : "Average size"}</div>
          <div className="mt-1 flex items-center gap-1">
            <span>{size ? "low" : "small"}</span>
            {RAMP.map((c) => (
              <span key={c} className="h-2.5 w-5" style={{ background: c }} />
            ))}
            <span>{size ? "high" : "large"}</span>
          </div>
          <div className="mt-1">Bubble size = {size ? `size ${sizeNo(size)} implants` : "all implants"}</div>
        </div>
      </div>
      <p className="mt-2 text-[11px] text-ink-muted">Hospitals and usage are synthetic demo data; city positions are real. Hover a bubble for details.</p>
    </div>
  );
}
