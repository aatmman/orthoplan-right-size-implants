import React, { useEffect, useMemo, useState } from "react";
import { AlertTriangle, Check, Clock, Plus, Search } from "lucide-react";
import { useApi, useDistributors, useSession } from "../session";
import { navigate } from "../router";
import {
  cx,
  Drawer,
  ErrorNote,
  Field,
  fmtDate,
  fmtDateTime,
  fmtINR,
  Loading,
  Modal,
  PageHeader,
  Panel,
  Pill,
  relHours,
  StatusBadge,
  Table,
  Td,
} from "../ui";
import { SIZE_COUNT, SIZE_IDS, sizeName, sizeNo } from "../../utils/sizes";

export interface Kit {
  id: string;
  status: string;
  hospital_id: string;
  hospital_name: string;
  distributor_name: string;
  surgeon_name: string;
  patient_ref: string;
  procedure: string;
  side: string;
  surgery_at: string;
  case_id: string | null;
  predicted_size: number;
  confidence: string;
  sizes: number[];
  notes: string;
  created_at: string;
  accepted_at?: string;
  packed_at?: string;
  dispatched_at?: string;
  received_at?: string;
  used_at?: string;
  returned_at?: string;
  reconciled_at?: string;
  units_total: number;
  units_used: number;
  units_missing: number;
  units_damaged: number;
  received_hours_before: number | null;
  late: boolean;
  invoice: { id: string; status: string; total: number } | null;
}

interface KitItem {
  id: number;
  unit_id: string;
  size_id: number;
  state: string;
  lot: string;
  serial: string;
  expiry: string;
  reprocess_count: number;
  size_label: string;
  unit_price_inr: number;
}
interface KitDetail extends Kit {
  items: KitItem[];
  events: { ts: string; type: string; message: string; user_name: string | null; org_name: string | null }[];
  invoice: any;
}

const FILTERS: { id: string; label: string; statuses?: string }[] = [
  { id: "active", label: "Open", statuses: "requested,accepted,packed,dispatched,received,used,returned" },
  { id: "action", label: "Needs my action" },
  { id: "closed", label: "Closed", statuses: "reconciled,cancelled" },
  { id: "all", label: "All" },
];

/** Which lifecycle step the signed-in role is responsible for, per kit status. */
/** The activity log stores internal size ids (1..9); show the company's size numbers (0..8) like the rest of the page. */
const showSizes = (m: string) =>
  m
    .replace(/^Requested sizes ([\d, ]+) \(predicted (\d+)/, (_, list: string, p: string) => `Requested sizes ${list.split(",").map((x) => sizeNo(Number(x.trim()))).join(", ")} (predicted ${sizeNo(Number(p))}`)
    .replace(/\(size (\d+), lot/g, (_, id: string) => `(size ${sizeNo(Number(id))}, lot`)
    .replace(/-(\d+(?:\.\d+)?) h before surgery/g, "$1 h after the surgery time")
    .replace(/Emergency supply of size (\d+)/, (_, id: string) => `Emergency supply of size ${sizeNo(Number(id))}`);

export function needsAction(role: string, status: string) {
  if (role === "distributor_ops") return ["requested", "accepted", "packed", "returned"].includes(status);
  if (role === "hospital_ops") return ["dispatched", "received", "used"].includes(status);
  if (role === "surgeon") return status === "received";
  return false;
}

export function SurgeryCell({ kit }: { kit: Kit }) {
  const hours = (Date.parse(kit.surgery_at) - Date.now()) / 3600000;
  const atRisk = hours > 0 && hours < 48 && ["requested", "accepted", "packed", "dispatched"].includes(kit.status);
  return (
    <div>
      <div className="text-ink">{fmtDateTime(kit.surgery_at)}</div>
      <div className={cx("text-xs", atRisk ? "font-medium text-danger" : "text-ink-muted")}>
        {atRisk && <AlertTriangle className="mr-1 inline h-3 w-3" />}
        {relHours(kit.surgery_at)}
      </div>
    </div>
  );
}

export function KitsPage({ params }: { params: URLSearchParams }) {
  const { user } = useSession();
  const [filter, setFilter] = useState("active");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState(false);
  const f = FILTERS.find((x) => x.id === filter)!;
  const { data, loading, error, reload } = useApi<{ kits: Kit[] }>(`/kits${f.statuses ? `?status=${f.statuses}` : ""}`);
  const openId = params.get("id");

  const rows = useMemo(() => {
    let k = data?.kits || [];
    if (filter === "action") k = k.filter((x) => needsAction(user!.role, x.status));
    if (q.trim()) {
      const t = q.trim().toLowerCase();
      k = k.filter((x) => [x.id, x.patient_ref, x.hospital_name, x.surgeon_name, x.distributor_name].some((v) => v?.toLowerCase().includes(t)));
    }
    if (filter === "active" || filter === "action") k = [...k].sort((a, b) => a.surgery_at.localeCompare(b.surgery_at));
    return k;
  }, [data, filter, q, user]);

  const isDist = user!.role === "distributor_ops";
  return (
    <>
      <PageHeader
        title={isDist ? "Kit orders" : "Kits"}
        subtitle={
          isDist
            ? "Requests from hospitals. Accept, pack from stock (first-expiry-first), dispatch, and reconcile returns."
            : user!.role === "manufacturer_ops"
              ? "Every right-size kit across your network, from request to return: what was sent, what was used and what came back."
              : user!.role === "hospital_ops"
                ? "Kits for your hospital's cases. Check each kit in at least 48 hours before surgery, record what was used, and send the rest back."
                : "Every right-size kit for your cases, from request to return. Kits must be checked in at least 48 hours before surgery."
        }
        actions={
          user!.role === "surgeon" && (
            <button type="button" className="btn btn-primary btn-sm" onClick={() => setCreating(true)}>
              <Plus className="h-4 w-4" /> New kit request
            </button>
          )
        }
      />
      <Panel pad={false}>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line px-5 py-3">
          <div className="flex gap-1">
            {FILTERS.map((x) => (
              <button
                key={x.id}
                type="button"
                onClick={() => setFilter(x.id)}
                className={cx("rounded-md px-3 py-1.5 text-sm font-medium", filter === x.id ? "bg-subtle text-ink" : "text-ink-secondary hover:text-ink")}
              >
                {x.label}
              </button>
            ))}
          </div>
          <div className="relative w-full sm:w-72">
            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-ink-muted" />
            <input className="input !py-2 !pl-9" placeholder="Search kit, patient, hospital…" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
        </div>
        {loading && !data ? (
          <Loading />
        ) : error ? (
          <div className="p-5">
            <ErrorNote>{error}</ErrorNote>
          </div>
        ) : (
          <Table
            head={["Kit", "Surgery", "Patient", isDist || user!.role === "manufacturer_ops" ? "Hospital" : "Surgeon", "Sizes", "Status", ""]}
            empty={filter === "action" ? "Nothing waiting on you." : "No kits match."}
          >
            {rows.map((k) => (
              <tr key={k.id} className="cursor-pointer hover:bg-subtle/60" onClick={() => navigate("/app/kits", { id: k.id })}>
                <Td mono>{k.id}</Td>
                <Td>
                  <SurgeryCell kit={k} />
                </Td>
                <Td>
                  <div className="text-ink">{k.patient_ref}</div>
                  <div className="text-xs text-ink-muted">
                    {k.procedure.replace("Primary total hip arthroplasty", "Primary THA")} · {k.side}
                  </div>
                </Td>
                <Td>{isDist || user!.role === "manufacturer_ops" ? k.hospital_name : k.surgeon_name}</Td>
                <Td mono>
                  {k.sizes.map(sizeNo).join(" · ")}
                  {k.confidence === "low" && <Pill tone="warn">±2</Pill>}
                </Td>
                <Td>
                  <div className="flex items-center gap-1.5">
                    <StatusBadge status={k.status} />
                    {k.late && <Pill tone="bad">Late</Pill>}
                    {k.units_missing > 0 && <Pill tone="bad">{k.units_missing} missing</Pill>}
                  </div>
                </Td>
                <Td className="text-right">
                  {needsAction(user!.role, k.status) && <span className="text-xs font-medium text-primary">Action needed →</span>}
                </Td>
              </tr>
            ))}
          </Table>
        )}
      </Panel>
      <KitDrawer id={openId} onClose={() => navigate("/app/kits")} onChanged={reload} />
      <Modal open={creating} onClose={() => setCreating(false)} title="New kit request" wide>
        <KitRequestForm
          onCreated={(id) => {
            setCreating(false);
            reload();
            navigate("/app/kits", { id });
          }}
        />
      </Modal>
    </>
  );
}

const STEPS: { key: keyof Kit; label: string }[] = [
  { key: "created_at", label: "Requested" },
  { key: "accepted_at", label: "Accepted" },
  { key: "packed_at", label: "Packed" },
  { key: "dispatched_at", label: "Dispatched" },
  { key: "received_at", label: "Checked in" },
  { key: "used_at", label: "Surgery" },
  { key: "returned_at", label: "Returned" },
  { key: "reconciled_at", label: "Reconciled" },
];

export function KitDrawer({ id, onClose, onChanged }: { id: string | null; onClose: () => void; onChanged: () => void }) {
  const { api, user } = useSession();
  const [kit, setKit] = useState<KitDetail | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [sel, setSel] = useState<Record<string, string>>({});

  useEffect(() => {
    setKit(null);
    setErr(null);
    setSel({});
    if (id) api<{ kit: KitDetail }>(`/kits/${id}`).then((d) => setKit(d.kit)).catch((e) => setErr(e.message));
  }, [id, api]);

  const act = async (path: string, body?: unknown) => {
    setBusy(true);
    setErr(null);
    try {
      const d = await api<{ kit: KitDetail }>(`/kits/${id}/${path}`, body ?? {});
      setKit(d.kit);
      setSel({});
      onChanged();
    } catch (e) {
      setErr((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const role = user!.role;
  const k = kit;
  let footer: React.ReactNode = null;
  let itemMode: "none" | "checkin" | "usage" | "reconcile" = "none";
  if (k) {
    const isHosp = role === "hospital_ops" || role === "surgeon";
    if (role === "distributor_ops" && k.status === "requested")
      footer = (
        <>
          <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => act("cancel")}>Decline</button>
          <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act("accept")}>Accept request</button>
        </>
      );
    else if (role === "distributor_ops" && k.status === "accepted")
      footer = <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act("pack")}>Pack from stock</button>;
    else if (role === "distributor_ops" && k.status === "packed")
      footer = <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act("dispatch")}>Mark dispatched</button>;
    else if (role === "distributor_ops" && k.status === "returned") {
      itemMode = "reconcile";
      const missing = Object.entries(sel).filter(([, v]) => v === "missing").map(([u]) => u);
      footer = (
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act("reconcile", { missing_unit_ids: missing })}>
          Verify return & raise invoice{missing.length ? ` (${missing.length} missing)` : ""}
        </button>
      );
    } else if (role === "hospital_ops" && k.status === "dispatched") {
      itemMode = "checkin";
      const exceptions = Object.fromEntries(Object.entries(sel).filter(([, v]) => v !== "ok").map(([u, v]) => [u, v === "missing" ? "missing_on_arrival" : "damaged"]));
      footer = (
        <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act("receive", { exceptions })}>
          Confirm check-in{Object.keys(exceptions).length ? ` with ${Object.keys(exceptions).length} exception(s)` : ""}
        </button>
      );
    } else if (isHosp && k.status === "received") {
      itemMode = "usage";
      const used = Object.entries(sel).filter(([, v]) => v === "used").map(([u]) => u);
      footer = (
        <button className="btn btn-primary btn-sm" disabled={busy || !used.length} onClick={() => act("usage", { used_unit_ids: used })}>
          Record {used.length || ""} implanted unit{used.length === 1 ? "" : "s"}
        </button>
      );
    } else if (role === "hospital_ops" && k.status === "used")
      footer = <button className="btn btn-primary btn-sm" disabled={busy} onClick={() => act("return")}>Send unused units back</button>;
    else if ((role === "surgeon" || role === "hospital_ops") && ["requested", "accepted", "packed"].includes(k.status))
      footer = <button className="btn btn-secondary btn-sm" disabled={busy} onClick={() => act("cancel")}>Cancel request</button>;
  }

  return (
    <Drawer
      open={Boolean(id)}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2.5">
          <span className="font-mono">{id}</span>
          {k && <StatusBadge status={k.status} />}
          {k?.late && <Pill tone="bad">Late arrival</Pill>}
        </span>
      }
      subtitle={k ? `${k.patient_ref} · ${k.procedure} (${k.side}) · ${k.hospital_name}` : undefined}
      footer={
        footer || err ? (
          <div className="flex flex-wrap items-center justify-end gap-2">
            {err && <span className="mr-auto text-sm text-danger">{err}</span>}
            {footer}
          </div>
        ) : undefined
      }
    >
      {!k ? (
        err ? <ErrorNote>{err}</ErrorNote> : <Loading />
      ) : (
        <div className="space-y-6">
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 text-sm sm:grid-cols-3">
            <div>
              <dt className="text-xs text-ink-secondary">Surgery</dt>
              <dd className="mt-0.5 text-ink">{fmtDateTime(k.surgery_at)}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-secondary">Surgeon</dt>
              <dd className="mt-0.5 text-ink">{k.surgeon_name}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-secondary">Distributor</dt>
              <dd className="mt-0.5 text-ink">{k.distributor_name}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-secondary">Predicted size</dt>
              <dd className="mt-0.5 font-mono text-ink">
                {sizeNo(k.predicted_size)} <span className="font-sans text-xs text-ink-muted">({k.confidence} confidence)</span>
              </dd>
            </div>
            <div>
              <dt className="text-xs text-ink-secondary">Kit sizes</dt>
              <dd className="mt-0.5 font-mono text-ink">{k.sizes.map(sizeNo).join(", ")}</dd>
            </div>
            <div>
              <dt className="text-xs text-ink-secondary">vs full tray</dt>
              <dd className="mt-0.5 text-ink">
                {k.sizes.length} of {SIZE_COUNT} sizes <span className="text-xs text-success">(−{SIZE_COUNT - k.sizes.length})</span>
              </dd>
            </div>
            {k.received_hours_before !== null && (
              <div>
                <dt className="text-xs text-ink-secondary">{k.received_hours_before < 0 ? "Arrived after surgery time" : "Arrived before surgery"}</dt>
                <dd className={cx("mt-0.5", k.late ? "font-medium text-danger" : "text-ink")}>{Math.abs(Math.round(k.received_hours_before * 10) / 10)} h{k.received_hours_before < 0 ? " late" : ""}</dd>
              </div>
            )}
            {k.case_id && /^PC-/i.test(k.case_id) && (
              <div>
                <dt className="text-xs text-ink-secondary">Planning case</dt>
                <dd className="mt-0.5">
                  {user!.role === "surgeon" && /^PC-/i.test(k.case_id) ? (
                    <a className="font-mono text-primary hover:underline" href={`#/app/patients?id=${k.case_id}`}>{k.case_id}</a>
                  ) : (
                    <span className="font-mono text-ink">{k.case_id}</span>
                  )}
                </dd>
              </div>
            )}
          </dl>
          {k.notes && <div className="rounded-md bg-subtle px-3 py-2 text-sm text-ink-secondary">{k.notes}</div>}

          <ol className="flex items-start overflow-x-auto">
            {STEPS.map((s, i) => {
              const at = k[s.key] as string | undefined;
              const done = Boolean(at) && k.status !== "cancelled";
              return (
                <li key={s.key} className="flex min-w-[76px] flex-1 flex-col items-center text-center">
                  <div className="flex w-full items-center">
                    <div className={cx("h-0.5 flex-1", i === 0 ? "bg-transparent" : done ? "bg-primary" : "bg-line")} />
                    <div className={cx("flex h-6 w-6 shrink-0 items-center justify-center rounded-full", done ? "bg-primary text-white" : "border border-line bg-white text-ink-muted")}>
                      {done ? <Check className="h-3.5 w-3.5" /> : <Clock className="h-3 w-3" />}
                    </div>
                    <div className={cx("h-0.5 flex-1", i === STEPS.length - 1 ? "bg-transparent" : STEPS[i + 1] && k[STEPS[i + 1].key] ? "bg-primary" : "bg-line")} />
                  </div>
                  <div className="mt-1.5 text-[11px] font-medium text-ink">{s.label}</div>
                  <div className="text-[10px] text-ink-muted">{at ? fmtDateTime(at) : ""}</div>
                </li>
              );
            })}
          </ol>

          <div>
            <h3 className="mb-2 text-sm font-semibold text-ink">Manifest</h3>
            {k.items.length === 0 ? (
              <p className="text-sm text-ink-muted">Units are assigned when the distributor packs the kit.</p>
            ) : (
              <div className="overflow-hidden rounded-lg border border-line">
                <table className="w-full text-sm">
                  <thead className="bg-subtle text-xs text-ink-secondary">
                    <tr>
                      <th className="px-3 py-2 text-left font-medium">Size</th>
                      <th className="px-3 py-2 text-left font-medium">Serial / lot</th>
                      <th className="px-3 py-2 text-left font-medium">Expiry</th>
                      <th className="px-3 py-2 text-left font-medium">Reprocessed</th>
                      <th className="px-3 py-2 text-left font-medium">{itemMode === "none" ? "State" : itemMode === "checkin" ? "On arrival" : itemMode === "usage" ? "Implanted?" : "Returned?"}</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-line">
                    {k.items.map((it) => (
                      <tr key={it.id}>
                        <td className="px-3 py-2 font-mono">{sizeNo(it.size_id)}</td>
                        <td className="px-3 py-2">
                          <div className="font-mono text-[13px]">{it.serial}</div>
                          <div className="text-xs text-ink-muted">Lot {it.lot}</div>
                        </td>
                        <td className="px-3 py-2">{fmtDate(it.expiry)}</td>
                        <td className="px-3 py-2">{it.reprocess_count}×</td>
                        <td className="px-3 py-2">
                          {itemMode === "checkin" ? (
                            <select className="input !w-auto !py-1 !text-xs" value={sel[it.unit_id] || "ok"} onChange={(e) => setSel({ ...sel, [it.unit_id]: e.target.value })}>
                              <option value="ok">Present</option>
                              <option value="missing">Missing</option>
                              <option value="damaged">Damaged</option>
                            </select>
                          ) : itemMode === "usage" && it.state === "received" ? (
                            <label className="inline-flex items-center gap-2 text-sm">
                              <input type="checkbox" checked={sel[it.unit_id] === "used"} onChange={(e) => setSel({ ...sel, [it.unit_id]: e.target.checked ? "used" : "" })} />
                              Used
                            </label>
                          ) : itemMode === "reconcile" && it.state === "returned" ? (
                            <select className="input !w-auto !py-1 !text-xs" value={sel[it.unit_id] || "ok"} onChange={(e) => setSel({ ...sel, [it.unit_id]: e.target.value })}>
                              <option value="ok">Received back</option>
                              <option value="missing">Missing</option>
                            </select>
                          ) : (
                            <ItemState state={it.state} />
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>

          {k.invoice && (
            <div className="rounded-lg border border-line p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-ink">Invoice {k.invoice.id}</h3>
                <StatusBadge status={k.invoice.status} />
              </div>
              <div className="mt-2 text-sm text-ink-secondary">
                Billed only for implanted units: {k.invoice.lines.length} line(s), total {fmtINR(k.invoice.total)} incl. GST.
              </div>
            </div>
          )}

          <div>
            <h3 className="mb-2 text-sm font-semibold text-ink">Activity</h3>
            <ol className="space-y-3 border-l border-line pl-4">
              {k.events.map((e, i) => (
                <li key={i} className="relative">
                  <span className="absolute -left-[21px] top-1.5 h-2 w-2 rounded-full bg-line-strong" />
                  <div className="text-sm text-ink">{showSizes(e.message)}</div>
                  <div className="text-xs text-ink-muted">
                    {fmtDateTime(e.ts)}
                    {e.user_name ? ` · ${e.user_name}` : ""}
                    {e.org_name ? `, ${e.org_name}` : ""}
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      )}
    </Drawer>
  );
}

function ItemState({ state }: { state: string }) {
  const map: Record<string, [string, "neutral" | "good" | "bad" | "info" | "warn"]> = {
    packed: ["Packed", "info"],
    received: ["At hospital", "info"],
    used: ["Implanted", "good"],
    returned: ["Returned", "neutral"],
    missing_on_arrival: ["Missing on arrival", "bad"],
    missing_on_return: ["Not returned", "bad"],
    damaged: ["Damaged", "warn"],
  };
  const [l, t] = map[state] || [state, "neutral"];
  return <Pill tone={t}>{l}</Pill>;
}

/** Surgeon kit request. Pre-filled from the planning case when opened from the workstation. */
export function KitRequestForm({
  initial,
  onCreated,
}: {
  initial?: { predicted_size: number; confidence: "high" | "medium" | "low"; case_id?: string; basis?: React.ReactNode };
  onCreated: (id: string) => void;
}) {
  const { api } = useSession();
  const orgs = useDistributors();
  const tomorrow = new Date(Date.now() + 4 * 86400000);
  tomorrow.setHours(9, 0, 0, 0);
  const pad = (n: number) => String(n).padStart(2, "0");
  const localIso = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const [form, setForm] = useState({
    patient_ref: "",
    procedure: "Primary total hip arthroplasty",
    side: "right",
    surgery_at: localIso(tomorrow),
    distributor_id: "",
    predicted_size: initial?.predicted_size ?? 5,
    confidence: initial?.confidence ?? "medium",
    notes: "",
  });
  const [sizes, setSizes] = useState<number[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!form.distributor_id && orgs?.organizations.length) setForm((f) => ({ ...f, distributor_id: orgs.organizations[0].id }));
  }, [orgs, form.distributor_id]);
  useEffect(() => {
    api<{ sizes: number[] }>(`/kits/recommend?predicted=${form.predicted_size}&confidence=${form.confidence}`).then((d) => setSizes(d.sizes)).catch(() => setSizes(null));
  }, [form.predicted_size, form.confidence, api]);

  const hoursAhead = (Date.parse(form.surgery_at) - Date.now()) / 3600000;
  const set = (k: string, v: string | number) => setForm((f) => ({ ...f, [k]: v }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setErr(null);
    try {
      const d = await api<{ kit: { id: string } }>("/kits", { ...form, surgery_at: new Date(form.surgery_at).toISOString(), case_id: initial?.case_id || null, sizes });
      onCreated(d.kit.id);
    } catch (e2) {
      setErr((e2 as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      {initial?.basis && <div className="rounded-lg border border-primary/15 bg-primary-soft px-4 py-3 text-sm text-ink">{initial.basis}</div>}
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Patient reference" hint="Hospital MRN or case number — no names.">
          <input className="input" value={form.patient_ref} onChange={(e) => set("patient_ref", e.target.value)} required placeholder="MRN-…" />
        </Field>
        <Field label="Surgery date & time">
          <input className="input" type="datetime-local" value={form.surgery_at} onChange={(e) => set("surgery_at", e.target.value)} required />
        </Field>
        <Field label="Procedure">
          <select className="input" value={form.procedure} onChange={(e) => set("procedure", e.target.value)}>
            <option>Primary total hip arthroplasty</option>
            <option>Hemiarthroplasty</option>
            <option>Revision hip arthroplasty</option>
          </select>
        </Field>
        <Field label="Side">
          <select className="input" value={form.side} onChange={(e) => set("side", e.target.value)}>
            <option value="right">Right</option>
            <option value="left">Left</option>
          </select>
        </Field>
        <Field label="Distributor">
          <select className="input" value={form.distributor_id} onChange={(e) => set("distributor_id", e.target.value)} required>
            {orgs?.organizations.map((o) => (
              <option key={o.id} value={o.id}>
                {o.name} — {o.city}
              </option>
            ))}
          </select>
        </Field>
        <div className="grid grid-cols-2 gap-3">
          <Field label="Predicted size">
            <select className="input" value={form.predicted_size} onChange={(e) => set("predicted_size", Number(e.target.value))} disabled={Boolean(initial)}>
              {SIZE_IDS.map((id) => <option key={id} value={id}>{sizeName(id)}</option>)}
            </select>
          </Field>
          <Field label="Confidence">
            <select className="input" value={form.confidence} onChange={(e) => set("confidence", e.target.value)}>
              <option value="high">High</option>
              <option value="medium">Medium</option>
              <option value="low">Low (±2)</option>
            </select>
          </Field>
        </div>
      </div>
      <Field label="Notes for the distributor" hint="Optional">
        <textarea className="input" rows={2} value={form.notes} onChange={(e) => set("notes", e.target.value)} />
      </Field>

      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-subtle px-4 py-3 text-sm">
        <div>
          <span className="text-ink-secondary">Kit: </span>
          <span className="font-mono font-medium text-ink">{sizes?.map(sizeNo).join(" · ") || "—"}</span>
          <span className="text-ink-secondary"> — {sizes?.length ?? "?"} units instead of the full {SIZE_COUNT}-size SIGNATURE tray</span>
        </div>
        {hoursAhead < 48 && (
          <span className="flex items-center gap-1.5 font-medium text-warning">
            <AlertTriangle className="h-4 w-4" /> Under 48 h to surgery — kit will likely arrive late
          </span>
        )}
      </div>
      <ErrorNote>{err}</ErrorNote>
      <div className="flex justify-end">
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {busy ? "Sending…" : "Send request"}
        </button>
      </div>
    </form>
  );
}
