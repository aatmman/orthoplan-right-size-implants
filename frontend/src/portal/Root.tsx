import React, { useEffect, useState } from "react";
import { CheckCircle2 } from "lucide-react";
import App, { type WorkstationTab } from "../App";
import { SessionProvider, useSession } from "./session";
import { navigate, useHashRoute } from "./router";
import { AuthPage } from "./AuthPage";
import { PortalShell, navFor } from "./PortalShell";
import { Loading } from "./ui";
import { DashboardPage } from "./pages/Dashboard";
import { KitRequestForm, KitsPage } from "./pages/Kits";
import { ImplantsPage, InventoryPage, InvoicesPage, TracePage } from "./pages/Operations";
import { AnalyticsPage, SettingsPage } from "./pages/Analytics";
import { DemandPage } from "./pages/Demand";
import { PatientsPage } from "./patients/PatientsPage";

const WS_TABS: WorkstationTab[] = ["case", "simulator", "sizing", "kits", "report"];

function PlanningPage({ params }: { params: URLSearchParams }) {
  const [created, setCreated] = useState<string | null>(null);
  const t = params.get("tab") as WorkstationTab | null;
  const tab = t && WS_TABS.includes(t) ? t : "case";
  return (
    <App
      mode="workstation"
      tab={tab}
      initialCaseId={params.get("case") || undefined}
      onTabChange={(next) => navigate("/app/plan", { tab: next, case: params.get("case") || undefined })}
      renderKitStep={({ caseMeta, measurements, prediction }) => {
        const band = prediction.confidence_band.toLowerCase();
        const confidence = band.includes("low") ? "low" : band.includes("high") ? "high" : "medium";
        if (created)
          return (
            <div className="mx-auto max-w-xl rounded-[10px] border border-line bg-white p-8 text-center">
              <CheckCircle2 className="mx-auto h-10 w-10 text-success" />
              <h2 className="mt-3 font-display text-lg font-semibold text-ink">Kit request {created} sent</h2>
              <p className="mt-1 text-sm text-ink-secondary">The distributor has been notified. You can follow it under Kits.</p>
              <div className="mt-5 flex justify-center gap-2">
                <button className="btn btn-secondary btn-sm" onClick={() => setCreated(null)}>
                  Request another
                </button>
                <button className="btn btn-primary btn-sm" onClick={() => navigate("/app/kits", { id: created })}>
                  Open kit
                </button>
              </div>
            </div>
          );
        return (
          <div className="mx-auto max-w-3xl rounded-[10px] border border-line bg-white p-6">
            <h2 className="font-display text-lg font-semibold text-ink">Request a right-size kit</h2>
            <p className="mb-5 mt-1 text-sm text-ink-secondary">Pre-filled from this plan. The distributor packs only these sizes instead of the full tray.</p>
            <KitRequestForm
              initial={{
                predicted_size: prediction.predicted_size_id,
                confidence,
                case_id: caseMeta.case_id,
                basis: (
                  <>
                    Planned size <b className="font-mono">{prediction.predicted_label}</b> from case{" "}
                    <span className="font-mono">{caseMeta.case_id}</span> — head Ø {measurements.head_diameter_mm.toFixed(1)} mm, canal{" "}
                    {measurements.canal_width_mm.toFixed(1)} mm. Confidence: {prediction.confidence_band}. Measurements are approximate, demo-grade.
                  </>
                ),
              }}
              onCreated={setCreated}
            />
          </div>
        );
      }}
    />
  );
}

function PortalRoutes({ path, params }: { path: string; params: URLSearchParams }) {
  const { user, ready } = useSession();
  useEffect(() => {
    if (ready && !user) navigate("/login");
  }, [ready, user]);
  if (!ready || !user) return <Loading label="Signing in…" />;
  const allowed = navFor(user.role).map((n) => n.path);
  const page = path.replace(/\/$/, "") || "/app";
  if (page !== "/app" && page !== "/app/settings" && !allowed.some((a) => a !== "/app" && page.startsWith(a))) {
    return (
      <PortalShell path={page}>
        <div className="py-20 text-center text-sm text-ink-secondary">This page isn't available for your role.</div>
      </PortalShell>
    );
  }
  const content = (() => {
    if (page === "/app") return <DashboardPage />;
    if (page.startsWith("/app/plan")) return <PlanningPage params={params} />;
    if (page.startsWith("/app/patients")) return <PatientsPage params={params} />;
    if (page.startsWith("/app/kits")) return <KitsPage params={params} />;
    if (page.startsWith("/app/inventory")) return <InventoryPage />;
    if (page.startsWith("/app/invoices")) return <InvoicesPage />;
    if (page.startsWith("/app/implants")) return <ImplantsPage />;
    if (page.startsWith("/app/trace")) return <TracePage />;
    if (page.startsWith("/app/analytics")) return <AnalyticsPage />;
    if (page.startsWith("/app/demand")) return <DemandPage />;
    if (page.startsWith("/app/settings")) return <SettingsPage />;
    return <DashboardPage />;
  })();
  return (
    <PortalShell path={page} flush={page.startsWith("/app/plan")}>
      {content}
    </PortalShell>
  );
}

function Routes() {
  const { path, params } = useHashRoute();
  const { user, ready } = useSession();
  useEffect(() => {
    if (ready && user && (path === "/login" || path === "/register")) navigate("/app");
  }, [ready, user, path]);
  useEffect(() => {
    if (path.startsWith("/")) window.scrollTo(0, 0); // "#impact"-style anchors on the home page keep their scroll
  }, [path]);
  if (path === "/login" || path === "/register" || path === "/forgot") return <AuthPage mode={path.slice(1) as "login" | "register" | "forgot"} />;
  if (path.startsWith("/app")) return <PortalRoutes path={path} params={params} />;
  return <App mode="landing" onEnterPortal={(tab) => (user ? navigate(user.role === "surgeon" ? "/app/plan" : "/app", user.role === "surgeon" ? { tab } : undefined) : navigate("/login"))} />;
}

export default function Root() {
  return (
    <SessionProvider>
      <Routes />
    </SessionProvider>
  );
}
