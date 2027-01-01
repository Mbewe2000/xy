"use client";

import { QueryClient, QueryClientProvider, useIsFetching, useQueryClient } from "@tanstack/react-query";
import { usePathname, useSearchParams } from "next/navigation";
import { Activity, type CSSProperties, type TouchEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { API, AUTH, ApiError, useApi, write } from "@/lib/api";
import { installGlass } from "@/lib/glass";
import { dayKey } from "@/lib/format";
import { Dock, dockTabs, type DockTab } from "./navigation";
import { navigate, type Place, PlaceContext, takeKeepScroll } from "@/lib/navigation";
import type { Profile } from "@/lib/types";
import { AuthScreen, Brand } from "./auth";
import { CardAppearance } from "./balance-card";
import { Dashboard } from "./dashboard";
import { Reports } from "./reports";
import { Calendar, Planner } from "./planner";
import { AccountSettings } from "./settings";
import { QuickActionSheet, type QuickAction } from "./quick-actions";
import { Boundary, ErrorNote, Notify, Skeleton } from "./ui";

// Resolve bookmarked Money pages before choosing the active tab.
function screenPath(path: string) {
  const [, route, section] = path.split("/");
  if (route !== "money") return path;
  if (section === "calendar") return "/calendar";
  if (section === "transactions" || section === "budgets") return "/reports/" + section;
  return "/settings/" + (section || "accounts");
}

function tabFor(path: string) {
  const route = path.split("/")[1];
  if (route === "tasks" || route === "projects") return "planner";
  return route === "reports" ? "analytics" : route === "settings" ? "settings" : "home";
}

export function Daybook() {
  const [client] = useState(() => new QueryClient({ defaultOptions: {
    queries: { staleTime: 15_000, gcTime: 30 * 60_000, retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 1 },
  } }));
  return <QueryClientProvider client={client}><Workspace /></QueryClientProvider>;
}

function Workspace() {
  const path = usePathname();
  const params = useSearchParams();
  const legacyBudget = path === "/settings/budgets" || (path === "/settings" && params.get("tab") === "budgets");
  const pathname = legacyBudget ? "/reports/budgets" : screenPath(path);
  const query = legacyBudget ? "" : params.toString();
  useEffect(() => {
    if (legacyBudget) navigate("/reports/budgets", true);
  }, [legacyBudget]);
  const client = useQueryClient();
  const [quick, selectQuick] = useState<QuickAction | null>(null);
  const [feedback, setFeedback] = useState("");
  const profileQuery = useApi<Profile>(API + "me/");
  const unauthorized = profileQuery.error instanceof ApiError && [401, 403].includes(profileQuery.error.status);
  const profile = unauthorized ? undefined : profileQuery.data;
  const workspace = useRef<HTMLDivElement>(null);
  const theme = profile && (profile.theme === "glass" ? "glass" : "normal");
  useEffect(() => {
    const surface = theme === "glass" ? workspace.current : workspace.current?.querySelector<HTMLElement>(".dock");
    if (surface) return installGlass(surface);
  }, [theme]);

  const [view = "", key] = pathname.split("/").filter(Boolean);
  const active = tabFor(pathname);
  const [places, setPlaces] = useState<Record<string, Place>>({});
  if (places[active]?.path !== pathname || places[active].query !== query) setPlaces({ ...places, [active]: { path: pathname, query } });
  const dockIndex = dockTabs.findIndex(tab => tab.id === active);
  const [trail, setTrail] = useState({ active, direction: 0, plannerOrigin: "/settings" });
  if (trail.active !== active) {
    const previous = dockTabs.findIndex(tab => tab.id === trail.active);
    setTrail({
      active,
      direction: previous < 0 || dockIndex < 0 ? 0 : Math.sign(dockIndex - previous),
      plannerOrigin: active === "planner" ? places[trail.active]?.path ?? "/settings" : trail.plannerOrigin,
    });
  }
  const swipe = useRef<{ x: number; y: number } | null>(null);
  const warming = useWarmTabs(Boolean(profile));
  const forgetScroll = useScrollMemory(pathname);

  useEffect(() => {
    if (!feedback) return;
    const timer = setTimeout(() => setFeedback(""), 3000);
    return () => clearTimeout(timer);
  }, [feedback]);

  async function signOut() {
    try { await write(AUTH + "auth/session", undefined, { method: "DELETE" }); }
    catch (error) { if (!(error instanceof ApiError) || error.status !== 401) throw error; }
    await client.cancelQueries();
    client.removeQueries({ queryKey: ["planner"] });
    await profileQuery.refetch();
    setPlaces({});
    forgetScroll();
    navigate("/", true);
  }

  if (profileQuery.isPending) return <div className="loading-screen"><Brand /><Skeleton shape="screen"/></div>;
  if (!profile && profileQuery.error instanceof ApiError && ![401, 403].includes(profileQuery.error.status)) {
    return <div className="loading-screen"><Brand /><ErrorNote error={profileQuery.error} /><button className="button primary" onClick={() => profileQuery.refetch()}>Retry connection</button></div>;
  }
  if (!profile || ["verify-email", "reset-password"].includes(view)) {
    const initialFlow = view === "verify-email" ? "verify" : view === "reset-password" ? "reset" : "login";
    return <AuthScreen key={pathname} initialFlow={initialFlow} routeKey={key ? decodeURIComponent(key) : undefined}
      onAuthenticated={async () => Boolean((await profileQuery.refetch()).data)} />;
  }

  const today = dayKey(new Date(), profile.timezone);
  function panel(path: string) {
    const [route = "", key, detail] = path.split("/").filter(Boolean);
    if (route === "calendar") return <Calendar profile={profile!} today={today} open={selectQuick}/>;
    if (route === "tasks" || route === "projects") return <Planner profile={profile!} today={today} origin={trail.plannerOrigin}
      section={route === "projects" ? "projects" : key} selected={route === "projects" ? key : detail} open={selectQuick} />;
    if (route === "settings") return <AccountSettings section={key} detail={detail} open={selectQuick} profile={profile!} today={today} onSignOut={signOut} />;
    if (route === "reports") return <Reports section={key} open={selectQuick} profile={profile!} today={today}/>;
    return <Dashboard profile={profile!} today={today} open={selectQuick}/>;
  }
  function tabHref({ id, path }: DockTab) {
    const place = places[id];
    // Home and Settings always open at their roots. Analytics can resume a report.
    return id !== "analytics" || id === active || !place ? path : place.path + (place.query && "?" + place.query);
  }
  function swipeStart(event: TouchEvent) {
    const { clientX: x, clientY: y } = event.touches[0];
    const blocked = event.touches.length > 1 || x < 24 || x > innerWidth - 24 || (event.target as Element).closest("dialog,.account-rail,.circle-rail,.tabs,.table-wrap,input,textarea,[popover]");
    swipe.current = blocked ? null : { x, y };
  }
  function swipeEnd(event: TouchEvent) {
    const start = swipe.current;
    swipe.current = null;
    if (!start || dockIndex < 0) return;
    const x = event.changedTouches[0].clientX - start.x, y = event.changedTouches[0].clientY - start.y;
    const next = dockTabs[dockIndex - Math.sign(x)];
    if (next && Math.abs(x) > 70 && Math.abs(x) > Math.abs(y) * 2) navigate(tabHref(next));
  }
  return <div ref={workspace} className="workspace" data-theme={theme} data-screen={view || "home"}>
    <CardAppearance profile={profile}>
      <Notify value={setFeedback}>
        <main className="main" style={{ "--dir": trail.direction } as CSSProperties} onTouchStart={swipeStart} onTouchEnd={swipeEnd}>
          {dockTabs.map(({ id, path }) => {
            const place = places[id] ?? { path, query: "" };
            return <Activity key={id} mode={id === active || warming ? "visible" : "hidden"}>
              <div className="panel" hidden={id !== active}><PlaceContext value={place}><Boundary path={place.path}>{panel(place.path)}</Boundary></PlaceContext></div>
            </Activity>;
          })}
          {active === "planner" && <div className="panel">
            <PlaceContext value={places.planner}>
              <Boundary path={pathname}>{panel(pathname)}</Boundary>
            </PlaceContext>
          </div>}
        </main>
      </Notify>
      <Dock activeIndex={dockIndex} hrefFor={tabHref}/>
      {quick && <QuickActionSheet action={quick} today={today} onSelect={selectQuick}
        onClose={() => selectQuick(null)}
        onSaved={() => { selectQuick(null); setFeedback("Saved to Daybook"); }}/>}
      {feedback && <div className="toast" data-glass="lens" role="status">{feedback}</div>}
    </CardAppearance>
  </div>;
}

/** Runs the hidden tabs once after the open tab has loaded, so their data is ready before the first visit. */
function useWarmTabs(ready: boolean) {
  const [stage, setStage] = useState<"waiting" | "warming" | "done">("waiting");
  // Once the tabs are warm, background requests no longer need to render the whole workspace.
  const fetching = useIsFetching({ predicate: () => ready && stage !== "done" });
  if (!ready && stage !== "waiting") setStage("waiting");
  useEffect(() => {
    if (!ready || stage === "done" || fetching) return;
    const timer = setTimeout(() => setStage(stage === "waiting" ? "warming" : "done"), 500);
    return () => clearTimeout(timer);
  }, [ready, stage, fetching]);
  return stage === "warming";
}

/** Keeps a scroll position for each address, because all tabs share the page's scrollbar. */
function useScrollMemory(pathname: string) {
  const positions = useRef<Record<string, number>>({});
  const shown = useRef<string | null>(null);
  useLayoutEffect(() => {
    const first = shown.current === null;
    shown.current = pathname;
    if (!takeKeepScroll() && !first) window.scrollTo(0, positions.current[pathname] ?? 0);
  }, [pathname]);
  useEffect(() => {
    const save = () => { if (shown.current !== null) positions.current[shown.current] = window.scrollY; };
    addEventListener("scroll", save, { passive: true });
    return () => removeEventListener("scroll", save);
  }, []);
  return () => { positions.current = {}; };
}
