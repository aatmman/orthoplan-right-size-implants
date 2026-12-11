import React, { useEffect, useMemo, useState } from "react";
import { ArrowLeft, Building2, Factory, Stethoscope, Truck } from "lucide-react";
import { apiRequest, useSession, type Role } from "./session";
import { navigate } from "./router";
import { ErrorNote, Field } from "./ui";

const DEMO_ACCOUNTS: { email: string; who: string; role: string; icon: React.FC<{ className?: string }> }[] = [
  { email: "surgeon@metro.demo", who: "Dr. Ananya Kulkarni", role: "Surgeon · Metro Ortho Center", icon: Stethoscope },
  { email: "ot@metro.demo", who: "Sunita Deshpande", role: "OT & CSSD · Metro Ortho Center", icon: Building2 },
  { email: "ops@westernortho.demo", who: "Amit Shah", role: "Distributor · Western Ortho Supplies", icon: Truck },
  { email: "quality@meridian.demo", who: "Neha Joshi", role: "Manufacturer · Meridian Orthopaedics", icon: Factory },
];
const DEMO_PASSWORD = "Demo@1234";

const ROLES_BY_TYPE: Record<string, { value: Role; label: string }[]> = {
  hospital: [
    { value: "surgeon", label: "Surgeon" },
    { value: "hospital_ops", label: "OT / CSSD / stores staff" },
  ],
  distributor: [{ value: "distributor_ops", label: "Distributor operations" }],
  manufacturer: [{ value: "manufacturer_ops", label: "Manufacturer supply chain / quality" }],
};

function Brand({ dark }: { dark?: boolean }) {
  return (
    <a href="#/" className="inline-flex items-center gap-2.5">
      <div className={`flex h-8 w-8 items-center justify-center rounded-lg ${dark ? "bg-white/10 text-white ring-1 ring-white/15" : "bg-[#1E40AF] text-white shadow-[0_4px_14px_-4px_rgba(30,64,175,0.55)]"}`}>
        <svg viewBox="0 0 32 32" className="h-[18px] w-[18px]" fill="none" aria-hidden="true">
          <path d="M11.2 5.6a11 11 0 0 0 0 20.8" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" />
          <circle cx="20.6" cy="16" r="5.2" stroke="currentColor" strokeWidth="2.6" />
        </svg>
      </div>
      <span className={`font-display text-lg font-semibold tracking-tight ${dark ? "text-white" : "text-ink"}`}>OrthoPlan</span>
    </a>
  );
}

export function AuthPage({ mode }: { mode: "login" | "register" | "forgot" }) {
  const { signIn, register } = useSession();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [name, setName] = useState("");
  const [title, setTitle] = useState("");
  const [orgId, setOrgId] = useState("");
  const [role, setRole] = useState<Role | "">("");
  const [orgs, setOrgs] = useState<{ id: string; name: string; type: string; city: string }[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (mode === "register") apiRequest<{ organizations: typeof orgs }>("/auth/organizations").then((d) => setOrgs(d.organizations)).catch((e) => setError(e.message));
  }, [mode]);
  const org = useMemo(() => orgs.find((o) => o.id === orgId), [orgs, orgId]);
  useEffect(() => {
    const options = org ? ROLES_BY_TYPE[org.type] : [];
    setRole(options.length === 1 ? options[0].value : "");
  }, [org]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setBusy(true);
    try {
      if (mode === "login") await signIn(email, password);
      else await register({ name, email, password, org_id: orgId, role, title });
      navigate("/app");
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="grid min-h-screen bg-white lg:grid-cols-[1fr_520px]">
      <div className="relative hidden flex-col justify-between overflow-hidden bg-[#F5F7FB] p-12 lg:flex">
        {/* soft light backdrop: faint grid + two colour glows */}
        <div className="pointer-events-none absolute inset-0 bg-[linear-gradient(to_right,rgba(30,64,175,0.05)_1px,transparent_1px),linear-gradient(to_bottom,rgba(30,64,175,0.05)_1px,transparent_1px)] bg-[size:40px_40px] [mask-image:radial-gradient(ellipse_at_center,black_35%,transparent_75%)]" />
        <div className="pointer-events-none absolute -right-24 -top-24 h-[420px] w-[420px] rounded-full bg-[#7FD6F5]/30 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-10 h-[420px] w-[420px] rounded-full bg-[#9AAEFF]/30 blur-3xl" />
        <div className="relative"><Brand /></div>
        <div className="relative max-w-lg">
          <div className="mb-5 inline-flex items-center gap-2 rounded-full bg-white/80 px-3 py-1 text-xs font-medium text-[#1E40AF] shadow-sm ring-1 ring-[#DCE3FF] backdrop-blur">
            <span className="h-1.5 w-1.5 rounded-full bg-[#1E40AF]" />
            Surgeons · hospitals · distributors · manufacturers
          </div>
          <h2 className="font-display text-[36px] font-semibold leading-[1.12] tracking-[-0.02em] text-ink">
            Ship the 3 sizes the patient needs,{" "}
            <span className="text-[#1E40AF]">not the 30 the tray holds.</span>
          </h2>
          <p className="mt-4 text-[15px] leading-relaxed text-ink-secondary">
            Surgeons plan from biplanar X-rays, distributors pack right-size kits, hospitals check in and record usage, and manufacturers see
            demand, lots and recalls — on one shared record of every implant.
          </p>
          <div className="mt-8 grid gap-3">
            {[
              ["Predicted size ±1", "Kit requests built from the 3D plan with a safety margin"],
              ["48-hour arrival", "Tracked dispatch and digital manifest check-in"],
              ["One usage record", "Billing, traceability and model feedback from the same scan"],
            ].map(([t, d]) => (
              <div key={t} className="flex items-start gap-3 rounded-xl border border-white bg-white/70 px-4 py-3 shadow-[0_8px_24px_-14px_rgba(16,24,40,0.18)] backdrop-blur">
                <span className="mt-1 h-2 w-2 shrink-0 rounded-full bg-[#1E40AF]" />
                <div>
                  <div className="text-sm font-semibold text-ink">{t}</div>
                  <div className="text-[13px] text-ink-secondary">{d}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="relative text-xs text-ink-muted">Decision-support prototype, not for clinical use. Demo organisations and data are synthetic.</p>
      </div>

      <div className="flex flex-col px-6 py-10 sm:px-12">
        <div className="mb-10 flex items-center justify-between lg:hidden">
          <Brand />
        </div>
        <a href="#/" className="mb-8 inline-flex w-fit items-center gap-1.5 text-sm text-ink-secondary hover:text-ink">
          <ArrowLeft className="h-4 w-4" /> Back to home
        </a>

        {mode === "forgot" ? (
          <div className="max-w-sm">
            <h1 className="font-display text-2xl font-semibold text-ink">Reset your password</h1>
            <p className="mt-2 text-sm text-ink-secondary">
              Password resets are handled by your organisation's administrator in this version. Ask them to reset it, then sign in and change it
              under Settings.
            </p>
            <a href="#/login" className="btn btn-secondary mt-6">
              Back to sign in
            </a>
          </div>
        ) : (
          <form onSubmit={submit} className="w-full max-w-sm space-y-4">
            <div className="mb-2">
              <h1 className="font-display text-2xl font-semibold text-ink">{mode === "login" ? "Sign in" : "Create your account"}</h1>
              <p className="mt-1.5 text-sm text-ink-secondary">
                {mode === "login" ? (
                  <>
                    New here?{" "}
                    <a href="#/register" className="font-medium text-primary hover:underline">
                      Create an account
                    </a>
                  </>
                ) : (
                  <>
                    Already registered?{" "}
                    <a href="#/login" className="font-medium text-primary hover:underline">
                      Sign in
                    </a>
                  </>
                )}
              </p>
            </div>

            {mode === "register" && (
              <>
                <Field label="Full name">
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" required />
                </Field>
                <Field label="Organisation">
                  <select className="input" value={orgId} onChange={(e) => setOrgId(e.target.value)} required>
                    <option value="">Select…</option>
                    {(["hospital", "distributor", "manufacturer"] as const).map((t) => (
                      <optgroup key={t} label={t === "hospital" ? "Hospitals" : t === "distributor" ? "Distributors" : "Manufacturers"}>
                        {orgs.filter((o) => o.type === t).map((o) => (
                          <option key={o.id} value={o.id}>
                            {o.name} — {o.city}
                          </option>
                        ))}
                      </optgroup>
                    ))}
                  </select>
                </Field>
                {org && (
                  <Field label="Role">
                    <select className="input" value={role} onChange={(e) => setRole(e.target.value as Role)} required>
                      <option value="">Select…</option>
                      {ROLES_BY_TYPE[org.type].map((r) => (
                        <option key={r.value} value={r.value}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </Field>
                )}
                <Field label="Job title" hint="Optional">
                  <input className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
                </Field>
              </>
            )}

            <Field label="Work email">
              <input className="input" type="email" value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" required />
            </Field>
            <Field label="Password" hint={mode === "register" ? "At least 8 characters." : undefined}>
              <input
                className="input"
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === "login" ? "current-password" : "new-password"}
                required
              />
            </Field>
            {mode === "login" && (
              <div className="text-right">
                <a href="#/forgot" className="text-sm text-ink-secondary hover:text-primary">
                  Forgot password?
                </a>
              </div>
            )}
            <ErrorNote>{error}</ErrorNote>
            <button type="submit" className="btn btn-primary w-full" disabled={busy}>
              {busy ? "Please wait…" : mode === "login" ? "Sign in" : "Create account"}
            </button>
          </form>
        )}

        {mode === "login" && (
          <div className="mt-10 w-full max-w-sm">
            <div className="mb-2 text-xs font-medium uppercase tracking-wide text-ink-muted">Demo accounts (synthetic)</div>
            <div className="divide-y divide-line rounded-lg border border-line">
              {DEMO_ACCOUNTS.map((a) => (
                <button
                  key={a.email}
                  type="button"
                  onClick={() => {
                    setEmail(a.email);
                    setPassword(DEMO_PASSWORD);
                  }}
                  className="flex w-full items-center gap-3 px-3.5 py-2.5 text-left hover:bg-subtle"
                >
                  <a.icon className="h-4 w-4 shrink-0 text-ink-secondary" />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-medium text-ink">{a.who}</span>
                    <span className="block truncate text-xs text-ink-secondary">{a.role}</span>
                  </span>
                </button>
              ))}
            </div>
            <p className="mt-2 text-xs text-ink-muted">Click an account to fill the form. Password for all demo accounts: {DEMO_PASSWORD}</p>
          </div>
        )}
      </div>
    </div>
  );
}
