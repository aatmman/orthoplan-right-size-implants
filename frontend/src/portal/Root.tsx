import React, { useEffect, useState } from "react";
import App from "../App";
import { SessionProvider, useSession } from "./session";
import { navigate, useHashRoute } from "./router";
import { AuthPage } from "./AuthPage";
import { PortalShell, navFor } from "./PortalShell";
import { Loading } from "./ui";
import { DashboardPage } from "./pages/Dashboard";
import { KitsPage } from "./pages/Kits";
import { ImplantsPage, InventoryPage, InvoicesPage, TracePage } from "./pages/Operations";
import { AnalyticsPage, SettingsPage } from "./pages/Analytics";
import { DemandPage } from "./pages/Demand";
import { PatientsPage } from "./patients/PatientsPage";
import { StudiesPage } from "./patients/StudiesPage";

function PortalRoutes({ path, params }: { path: string; params: URLSearchParams }) {
  const { user, ready } = useSession();
  useEffect(() => {
    if (ready && !user) navigate("/login");
  }, [ready, user]);
  if (!ready || !user) return <Loading label="Signing in…" />;
  const allowed = navFor(user.role).map((n) => n.path);
  const page = path.replace(/\/$/, "") || "/app";
  if (page !== "/app" && page !== "/app/settings" && !page.startsWith("/app/plan") && !allowed.some((a) => a !== "/app" && page.startsWith(a))) {
    return (
      <PortalShell path={page}>
        <div className="py-20 text-center text-sm text-ink-secondary">This page isn't available for your role.</div>
      </PortalShell>
    );
  }
  const content = (() => {
    if (page === "/app") return <DashboardPage />;
    if (page.startsWith("/app/plan")) return <StudiesPage params={params} />;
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
    <PortalShell path={page}>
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
  if (path === "/login" || path === "/register" || path === "/forgot") return <AuthPage key={path} mode={path.slice(1) as "login" | "register" | "forgot"} />;
  if (path.startsWith("/app")) return <PortalRoutes path={path} params={params} />;
  return <App mode="landing" onEnterPortal={() => (user ? navigate(user.role === "surgeon" ? "/app/patients" : "/app") : navigate("/login"))} />;
}

export default function Root() {
  return (
    <SessionProvider>
      <Routes />
    </SessionProvider>
  );
}
