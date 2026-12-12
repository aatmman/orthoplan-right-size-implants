import React, { useMemo, useState } from "react";
import { Activity, Building2, Download, Factory, Info, MapPinned, Target, TrendingUp } from "lucide-react";
import { useApi, useSession } from "../session";
import { cx, DemoNote, ErrorNote, Loading, PageHeader, Panel, Pill, Stat, Table, Td } from "../ui";
import { SIZE_COUNT, sizeName, sizeNo } from "../../utils/sizes";
import { DemandMap } from "./DemandMap";

interface HeatRow {
  key: string;
  label: string;
  sub: string;
  counts: number[];
  total: number;
  hospitals: number;
  mean_size: number;
  core_sizes: number[];
  lat?: number | null;
  lng?: number | null;
}
interface PlanRow {
  size: number;
  forecast: number[];
  forecast_total: number;
  weekly_demand: number;
  kit_exposure_per_week: number;
  safety_stock: number;
  target_stock: number;
  usable: number;
  in_kits: number;
  retiring: number;
  weeks_of_cover: number | null;
  recommended_qty: number;
  schedule: number[];
  order_by: string;
}
interface Demand {
  window_months: number;
  sizes: number[];
  hospitals: number;
  heatmap: Record<"region" | "city" | "hospital", HeatRow[]>;
  history: { months: string[]; totals: number[]; by_size: number[][] };
  forecast: { months: string[]; totals: number[]; low: number[]; high: number[]; method: string };
  backtest: { months: string[]; total_wape_pct: number | null; size_wape_pct: number | null; forecast_totals: number[]; actual_totals: number[] };
  plan: PlanRow[];
  params: { lead_weeks: number; kit_cycle_days: number; service_z: number; horizon_months: number; reprocess_limit: number };
}

// Sequential single-hue ramp (light -> dark), anchored on the product blue.
const RAMP = ["#EEF3FF", "#D5E1FD", "#AFC4FA", "#7F9CF2", "#4F72E3", "#2A4FC7", "#1C3A96"];
function rampColor(t: number) {
  if (t <= 0) return "#F6F7F9";
  const x = Math.min(0.9999, t) * (RAMP.length - 1);
  return RAMP[Math.max(0, Math.floor(x))];
}
const monthLabel = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString("en-IN", { month: "short", year: "2-digit", timeZone: "UTC" });

export function DemandPage() {
  const { user } = useSession();
  const isMfr = user!.role === "manufacturer_ops";
  const [months, setMonths] = useState(12);
  const [grain, setGrain] = useState<"region" | "city" | "hospital">(isMfr ? "region" : "city");
  const [norm, setNorm] = useState<"share" | "count">("share");
  const { data, error } = useApi<Demand>(`/analytics/demand?months=${months}`);

  if (error) return <ErrorNote>{error}</ErrorNote>;
  if (!data) return <Loading />;
  const rows = data.heatmap[grain];
  const totalUsed = rows.reduce((a, r) => a + r.total, 0);

  return (
    <>
      <PageHeader
        eyebrow={isMfr ? "Network demand" : "Your territory"}
        title={isMfr ? "Demand & build plan" : "Demand & forecast"}
        subtitle={
          isMfr
            ? "Which sizes each region and hospital actually implants, what the next three months are likely to need, and how many of each size to build and when."
            : "Which sizes your hospitals implant, the forecast for the next three months, and how many units to reorder before stock runs short."
        }
        actions={
          <Segmented
            value={String(months)}
            onChange={(v) => setMonths(Number(v))}
            options={[
              { value: "3", label: "3 months" },
              { value: "6", label: "6 months" },
              { value: "12", label: "12 months" },
            ]}
          />
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        <Stat icon={Activity} label={`Implants, last ${data.window_months} months`} value={totalUsed.toLocaleString("en-IN")} hint={`${data.hospitals} hospitals`} />
        <Stat
          icon={TrendingUp}
          label={`Forecast, ${monthLabel(data.forecast.months[0])}`}
          value={Math.round(data.forecast.totals[0])}
          hint={`80% range ${Math.round(data.forecast.low[0])}–${Math.round(data.forecast.high[0])} implants`}
        />
        <Stat
          icon={Target}
          label="Forecast error on held-out months"
          value={data.backtest.total_wape_pct === null ? "—" : `${data.backtest.total_wape_pct}%`}
          hint={`volume WAPE, ${monthLabel(data.backtest.months[0])}–${monthLabel(data.backtest.months[2])}; per size ${data.backtest.size_wape_pct}%`}
          tone="default"
        />
        <Stat
          icon={isMfr ? Factory : Building2}
          label={isMfr ? "Sizes to build now" : "Sizes to reorder now"}
          value={data.plan.filter((p) => p.order_by === "now" && p.recommended_qty > 0).length}
          hint={`${data.plan.reduce((a, p) => a + p.schedule[0], 0)} units this month`}
          tone={data.plan.some((p) => p.order_by === "now") ? "warn" : "good"}
        />
      </div>

      <Panel
        className="mt-6"
        title="Demand map"
        subtitle="Where each size is used. Pick a size to see which areas use it most."
        actions={
          <Segmented
            value={grain}
            onChange={(v) => setGrain(v as typeof grain)}
            options={[
              { value: "region", label: "Region" },
              { value: "city", label: "City" },
              { value: "hospital", label: "Hospital" },
            ]}
          />
        }
      >
        <DemandMap rows={rows} grain={grain} />
      </Panel>

      <Panel
        className="mt-6"
        title="Size demand heat map"
        subtitle={norm === "share" ? "Each row shows how that area's implants are spread across sizes (row = 100%)." : "Number of implants of each size."}
        actions={
          <div className="flex flex-wrap items-center gap-2">
            <Segmented
              value={grain}
              onChange={(v) => setGrain(v as typeof grain)}
              options={[
                { value: "region", label: "Region" },
                { value: "city", label: "City" },
                { value: "hospital", label: "Hospital" },
              ]}
            />
            <Segmented
              value={norm}
              onChange={(v) => setNorm(v as typeof norm)}
              options={[
                { value: "share", label: "% of row" },
                { value: "count", label: "Count" },
              ]}
            />
          </div>
        }
      >
        <Heatmap rows={rows} norm={norm} />
      </Panel>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.35fr_1fr]">
        <ForecastPanel data={data} />
        <Panel title="What sets each area apart" subtitle="Average size and the sizes that make up 80% of implants." pad={false}>
          <div className="max-h-[360px] overflow-y-auto">
            <Table head={[grain === "hospital" ? "Hospital" : grain === "city" ? "City" : "Region", "Implants", "Avg size", "Core sizes (80%)"]}>
              {rows.map((r) => (
                <tr key={r.key}>
                  <Td>
                    <div className="font-medium text-ink">{r.label}</div>
                    {r.sub && <div className="text-xs text-ink-muted">{r.sub}</div>}
                  </Td>
                  <Td className="tabular-nums">{r.total}</Td>
                  <Td mono>{(r.mean_size - 1).toFixed(1)}</Td>
                  <Td mono>
                    {sizeNo(r.core_sizes[0])}–{sizeNo(r.core_sizes[r.core_sizes.length - 1])}
                  </Td>
                </tr>
              ))}
            </Table>
          </div>
        </Panel>
      </div>

      <PlanPanel data={data} isMfr={isMfr} />

      <div className="mt-4 flex gap-2 rounded-lg bg-white px-4 py-3 text-xs leading-relaxed text-ink-secondary ring-1 ring-[#E6E9F0]">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-ink-muted" />
        <span>
          {data.forecast.method} Target stock = lead-time demand ({data.params.lead_weeks} weeks) + safety stock (z = {data.params.service_z}) + units out in kits
          (each kit holds its sizes for about {data.params.kit_cycle_days} days). Units at the reprocess limit or expiring within the horizon are replaced. The
          usage history is synthetic, so these forecasts demonstrate the method, not real market demand.
        </span>
      </div>
      <DemoNote />
    </>
  );
}

function Segmented({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { value: string; label: string }[] }) {
  return (
    <div className="inline-flex rounded-lg bg-[#F1F3F7] p-0.5">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={cx("rounded-md px-3 py-1.5 text-[13px] font-medium transition", value === o.value ? "bg-white text-ink shadow-sm" : "text-ink-secondary hover:text-ink")}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

function Heatmap({ rows, norm }: { rows: HeatRow[]; norm: "share" | "count" }) {
  const [hover, setHover] = useState<{ r: number; s: number; x: number; y: number } | null>(null);
  const colTotals = Array.from({ length: SIZE_COUNT }, (_, s) => rows.reduce((a, r) => a + r.counts[s], 0));
  const maxCol = Math.max(1, ...colTotals);
  const values = rows.map((r) => r.counts.map((c) => (norm === "share" ? c / Math.max(1, r.total) : c)));
  const vmax = Math.max(1e-9, ...values.flat());
  const grid = "grid gap-[2px]";
  const gridStyle = { gridTemplateColumns: `minmax(150px,200px) repeat(${SIZE_COUNT},minmax(40px,1fr)) 64px` };

  return (
    <div className="relative overflow-x-auto" onMouseLeave={() => setHover(null)}>
      <div className="min-w-[640px]">
        {/* column totals */}
        <div className={cx(grid, "mb-1 items-end")} style={gridStyle}>
          <div className="pr-3 text-right text-[11px] text-ink-muted">All areas</div>
          {colTotals.map((c, s) => (
            <div key={s} className="flex h-10 items-end justify-center" title={`${sizeName(s + 1)}: ${c} implants`}>
              <div className="w-full rounded-t-[3px] bg-[#C9D5F5]" style={{ height: `${(c / maxCol) * 100}%`, minHeight: c ? 2 : 0 }} />
            </div>
          ))}
          <div />
        </div>
        {rows.map((r, ri) => (
          <div key={r.key} className={cx(grid, "items-center")} style={gridStyle}>
            <div className="truncate pr-3 text-right">
              <span className="text-[13px] font-medium text-ink">{r.label}</span>
              {r.sub && <span className="ml-1.5 text-[11px] text-ink-muted">{r.sub.split(",")[0]}</span>}
            </div>
            {r.counts.map((c, s) => {
              const v = values[ri][s];
              const t = v / vmax;
              return (
                <div
                  key={s}
                  onMouseEnter={(e) => {
                    const box = (e.currentTarget.offsetParent as HTMLElement).getBoundingClientRect();
                    const me = e.currentTarget.getBoundingClientRect();
                    setHover({ r: ri, s, x: me.left - box.left + me.width / 2, y: me.top - box.top });
                  }}
                  className={cx("flex h-8 items-center justify-center rounded-[4px] text-[10.5px] tabular-nums transition", hover?.r === ri && hover?.s === s && "ring-2 ring-ink/70")}
                  style={{ background: rampColor(t), color: t > 0.55 ? "#fff" : "#475569" }}
                >
                  {c > 0 && t > 0.3 ? (norm === "share" ? Math.round(v * 100) : c) : ""}
                </div>
              );
            })}
            <div className="pl-2 text-right text-[12px] font-medium tabular-nums text-ink-secondary">{r.total}</div>
          </div>
        ))}
        <div className={cx(grid, "mt-1.5")} style={gridStyle}>
          <div className="pr-3 text-right text-[11px] text-ink-muted">Size</div>
          {Array.from({ length: SIZE_COUNT }, (_, s) => (
            <div key={s} className="text-center text-[10.5px] tabular-nums text-ink-muted">
              {sizeNo(s + 1)}
            </div>
          ))}
          <div className="pl-2 text-right text-[11px] text-ink-muted">Total</div>
        </div>
        <div className="mt-4 flex items-center gap-3 text-[11px] text-ink-secondary">
          <span>{norm === "share" ? "Lower share" : "Fewer"}</span>
          <div className="flex gap-[2px]">
            {RAMP.map((c) => (
              <span key={c} className="h-2.5 w-7 rounded-sm" style={{ background: c }} />
            ))}
          </div>
          <span>{norm === "share" ? "Higher share of the row's implants" : "More implants"}</span>
        </div>
      </div>
      {hover && (
        <div
          className="pointer-events-none absolute z-10 -translate-x-1/2 -translate-y-full rounded-xl border border-[#E3E8F1] bg-white/95 px-3 py-2 text-xs text-ink shadow-[0_12px_32px_-12px_rgba(16,24,40,0.3)] backdrop-blur"
          style={{ left: hover.x, top: hover.y - 6 }}
        >
          <div className="font-semibold">
            {rows[hover.r].label} · size {sizeNo(hover.s + 1)}
          </div>
          <div className="mt-0.5 text-slate-300">
            {rows[hover.r].counts[hover.s]} implants · {Math.round((rows[hover.r].counts[hover.s] / Math.max(1, rows[hover.r].total)) * 100)}% of row
          </div>
        </div>
      )}
    </div>
  );
}

function ForecastPanel({ data }: { data: Demand }) {
  const [size, setSize] = useState<number | "all">("all");
  const [hover, setHover] = useState<number | null>(null);
  const hist = size === "all" ? data.history.totals : data.history.by_size.map((r) => r[size - 1]);
  const fc = size === "all" ? data.forecast.totals : data.plan[size - 1].forecast;
  const low = size === "all" ? data.forecast.low : fc.map((f) => Math.max(0, f - 1.28 * Math.sqrt(f)));
  const high = size === "all" ? data.forecast.high : fc.map((f) => f + 1.28 * Math.sqrt(f));
  const labels = [...data.history.months, ...data.forecast.months].map(monthLabel);
  const values = [...hist, ...fc];
  const n = values.length;
  const W = 640;
  const H = 230;
  const padL = 34;
  const padB = 26;
  const top = Math.max(1, ...values, ...high) * 1.12;
  const bw = (W - padL) / n;
  const y = (v: number) => (H - padB) - (v / top) * (H - padB - 8);
  const ticks = [0, 0.25, 0.5, 0.75, 1].map((t) => Math.round(top * t));

  return (
    <Panel
      title="Implants per month"
      subtitle="Last 12 months and the 3-month forecast with its 80% range."
      actions={
        <select className="input !w-auto !py-1.5 !text-[13px]" value={String(size)} onChange={(e) => setSize(e.target.value === "all" ? "all" : Number(e.target.value))}>
          <option value="all">All sizes</option>
          {data.sizes.map((s) => (
            <option key={s} value={s}>
              {sizeName(s)}
            </option>
          ))}
        </select>
      }
    >
      <div className="relative">
        <svg viewBox={`0 0 ${W} ${H}`} className="h-[240px] w-full" onMouseLeave={() => setHover(null)}>
          {ticks.map((t) => (
            <g key={t}>
              <line x1={padL} x2={W} y1={y(t)} y2={y(t)} stroke="#EEF0F4" />
              <text x={padL - 6} y={y(t) + 3} textAnchor="end" fontSize="10" fill="#94A3B8">
                {t}
              </text>
            </g>
          ))}
          <line x1={padL + hist.length * bw} x2={padL + hist.length * bw} y1={6} y2={H - padB} stroke="#CBD5E1" strokeDasharray="3 3" />
          <text x={padL + hist.length * bw + 6} y={14} fontSize="10" fill="#64748B">
            Forecast
          </text>
          {values.map((v, i) => {
            const isF = i >= hist.length;
            const x = padL + i * bw + bw * 0.18;
            const w = bw * 0.64;
            const fi = i - hist.length;
            return (
              <g key={i} onMouseEnter={() => setHover(i)}>
                <rect x={padL + i * bw} y={0} width={bw} height={H - padB} fill="transparent" />
                <path
                  d={`M${x},${y(0)} V${y(v) + 4} a4,4 0 0 1 4,-4 H${x + w - 4} a4,4 0 0 1 4,4 V${y(0)} Z`}
                  fill={isF ? "url(#hatch)" : hover === i ? "#1C3A96" : "#2A4FC7"}
                  stroke={isF ? "#2A4FC7" : "none"}
                  strokeWidth={isF ? 1 : 0}
                  opacity={v > 0 ? 1 : 0}
                />
                {isF && (
                  <g stroke="#1C3A96" strokeWidth="1.5">
                    <line x1={x + w / 2} x2={x + w / 2} y1={y(high[fi])} y2={y(low[fi])} />
                    <line x1={x + w / 2 - 5} x2={x + w / 2 + 5} y1={y(high[fi])} y2={y(high[fi])} />
                    <line x1={x + w / 2 - 5} x2={x + w / 2 + 5} y1={y(low[fi])} y2={y(low[fi])} />
                  </g>
                )}
                {(i % 2 === 0 || isF) && (
                  <text x={padL + i * bw + bw / 2} y={H - 8} textAnchor="middle" fontSize="10" fill={isF ? "#1E3A8A" : "#94A3B8"}>
                    {labels[i]}
                  </text>
                )}
              </g>
            );
          })}
          <defs>
            <pattern id="hatch" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">
              <rect width="6" height="6" fill="#E3EAFD" />
              <line x1="0" y1="0" x2="0" y2="6" stroke="#7F9CF2" strokeWidth="2" />
            </pattern>
          </defs>
        </svg>
        {hover !== null && (
          <div className="pointer-events-none absolute right-2 top-0 rounded-xl border border-[#E3E8F1] bg-white/95 px-3 py-2 text-xs text-ink shadow-[0_12px_32px_-12px_rgba(16,24,40,0.3)] backdrop-blur">
            <div className="font-semibold">{labels[hover]}</div>
            {hover < hist.length ? (
              <div className="text-slate-300">{values[hover]} implants (actual)</div>
            ) : (
              <div className="text-slate-300">
                {values[hover].toFixed(1)} forecast · range {low[hover - hist.length].toFixed(0)}–{high[hover - hist.length].toFixed(0)}
              </div>
            )}
          </div>
        )}
      </div>
      <div className="mt-2 flex gap-5 text-xs text-ink-secondary">
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm bg-[#2A4FC7]" /> Actual
        </span>
        <span className="flex items-center gap-1.5">
          <span className="h-2.5 w-2.5 rounded-sm border border-[#2A4FC7] bg-[#E3EAFD]" /> Forecast (whisker = 80% range)
        </span>
      </div>
    </Panel>
  );
}

function PlanPanel({ data, isMfr }: { data: Demand; isMfr: boolean }) {
  const [onlyAction, setOnlyAction] = useState(true);
  const rows = useMemo(() => {
    const r = [...data.plan].sort((a, b) => (a.order_by === "now" ? 0 : 1) - (b.order_by === "now" ? 0 : 1) || b.schedule[0] - a.schedule[0]);
    return onlyAction ? r.filter((x) => x.recommended_qty > 0 && x.forecast_total >= 0.5) : data.plan;
  }, [data, onlyAction]);
  const months = data.forecast.months.map(monthLabel);

  const exportCsv = () => {
    const head = ["size", "forecast_3m", "usable", "in_kits", "retiring", "target_stock", "weeks_of_cover", ...data.forecast.months.map((m) => `${isMfr ? "build" : "order"}_${m}`), "order_by"];
    const lines = data.plan.map((p) => [sizeNo(p.size), p.forecast_total, p.usable, p.in_kits, p.retiring, p.target_stock, p.weeks_of_cover ?? "", ...p.schedule, p.order_by].join(","));
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `${isMfr ? "build" : "reorder"}-plan-${data.forecast.months[0]}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <Panel
      className="mt-6"
      pad={false}
      title={isMfr ? "Build plan — what to make, when, and how many" : "Reorder plan — what to order, when, and how many"}
      subtitle={`Lead time ${data.params.lead_weeks} weeks. First month restores each size to its target stock; later months replace forecast use.`}
      actions={
        <div className="flex items-center gap-2">
          <label className="flex items-center gap-2 text-[13px] text-ink-secondary">
            <input type="checkbox" checked={onlyAction} onChange={(e) => setOnlyAction(e.target.checked)} /> Only sizes that need units
          </label>
          <button type="button" className="btn btn-secondary btn-sm" onClick={exportCsv}>
            <Download className="h-4 w-4" /> CSV
          </button>
        </div>
      }
    >
      <Table head={["Size", "Forecast use (3 mo)", "Usable stock", "In kits", "Retiring", "Target", "Cover", ...months, "Act by"]}>
        {rows.map((p) => {
          const coverTone = p.weeks_of_cover === null ? "" : p.weeks_of_cover < data.params.lead_weeks ? "text-danger font-semibold" : p.weeks_of_cover < data.params.lead_weeks * 2 ? "text-warning font-medium" : "";
          return (
            <tr key={p.size}>
              <Td mono className="font-semibold">
                {sizeNo(p.size)}
              </Td>
              <Td>
                <div className="flex items-center gap-2">
                  <span className="w-9 tabular-nums">{p.forecast_total.toFixed(1)}</span>
                  <div className="h-1.5 w-20 overflow-hidden rounded-full bg-[#EEF1F6]">
                    <div className="h-full rounded-full bg-[#4F72E3]" style={{ width: `${Math.min(100, (p.forecast_total / Math.max(...data.plan.map((x) => x.forecast_total))) * 100)}%` }} />
                  </div>
                </div>
              </Td>
              <Td className="tabular-nums">{p.usable}</Td>
              <Td className="tabular-nums">{p.in_kits}</Td>
              <Td className="tabular-nums">{p.retiring || "—"}</Td>
              <Td className="tabular-nums">{p.target_stock}</Td>
              <Td className={cx("tabular-nums", coverTone)}>{p.weeks_of_cover === null ? "—" : `${p.weeks_of_cover} wk`}</Td>
              {p.schedule.map((q, i) => (
                <Td key={i} className={cx("tabular-nums", i === 0 && q > 0 && "font-semibold text-ink")}>
                  {q || "—"}
                </Td>
              ))}
              <Td>{p.order_by === "now" ? <Pill tone="bad">Now</Pill> : <Pill>{monthLabel(p.order_by)}</Pill>}</Td>
            </tr>
          );
        })}
      </Table>
      {isMfr && (
        <div className="flex items-center gap-2 border-t border-[#EEF0F4] px-5 py-3 text-xs text-ink-secondary">
          <MapPinned className="h-4 w-4 text-ink-muted" />
          Total to build: {months.map((m, i) => `${m} ${data.plan.reduce((a, p) => a + p.schedule[i], 0)}`).join(" · ")} units
        </div>
      )}
    </Panel>
  );
}
