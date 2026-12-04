import "@fontsource-variable/outfit";
import { lazy, StrictMode, Suspense } from "react";
import { createRoot } from "react-dom/client";
import Landing from "./pages/Landing";
import "./styles.css";

// The dashboard carries the chain libraries, so the landing page does not load them.
const Dashboard = lazy(() => import("./pages/Dashboard"));
const isDashboard = location.pathname.replace(/\/+$/, "") === "/app";
if (isDashboard) document.title = "Dashboard · Noticer";

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    {isDashboard ? (
      <Suspense fallback={<p className="boot">Loading the dashboard…</p>}>
        <Dashboard />
      </Suspense>
    ) : (
      <Landing />
    )}
  </StrictMode>,
);
