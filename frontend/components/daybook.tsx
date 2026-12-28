"use client";

import { QueryClient, QueryClientProvider, useIsFetching, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowRightLeft, ArrowUpRight, CalendarDays, ChartPie,
  CircleHelp, ClipboardCheck, Coins, Eye, EyeOff, FolderKanban, House, PiggyBank, Plus, Settings, Wallet } from "lucide-react";
import { usePathname, useSearchParams } from "next/navigation";
import { Activity, type CSSProperties, type TouchEvent, useEffect, useLayoutEffect, useRef, useState } from "react";
import { API, AUTH, ApiError, useApi, write } from "@/lib/api";
import { dayKey } from "@/lib/format";
import { AppLink, navigate, type Place, PlaceContext, takeKeepScroll } from "@/lib/navigation";
import type { Profile } from "@/lib/types";
import { AuthScreen, Brand } from "./auth";
import { Dashboard } from "./dashboard";
import { Reports } from "./reports";
import { Money } from "./money";
import { Planner } from "./planner";
import { AccountSettings } from "./settings";
import { QuickForm, type QuickKind } from "./forms";
import { Boundary, ErrorNote, Modal, Spinner } from "./ui";

const tabs = [
  { id: "analytics", path: "/reports", name: "Analytics", icon: ChartPie },
  { id: "home", path: "/", name: "Home", icon: House },
  { id: "money", path: "/money", name: "Money", icon: Wallet },
  { id: "settings", path: "/settings", name: "Settings", icon: Settings },
];
function tabFor(path: string) {
  const route = path.split("/")[1];
  if (route === "money" || route === "calendar") return "money";
  return route === "reports" ? "analytics" : route === "settings" ? "settings" : "home";
}
const addChoices: { key: QuickKind; label: string; icon: typeof Plus }[] = [
  { key: "expense", label: "Expense", icon: ArrowUpRight }, { key: "income", label: "Income", icon: ArrowDownLeft },
  { key: "transfer", label: "Transfer", icon: ArrowRightLeft }, { key: "bill", label: "Bill or subscription", icon: Wallet },
  { key: "loan", label: "Loan", icon: CircleHelp }, { key: "task", label: "Task", icon: ClipboardCheck },
  { key: "project", label: "Project", icon: FolderKanban }, { key: "savings-project", label: "Savings project", icon: Wallet },
  { key: "event", label: "Calendar event", icon: CalendarDays },
];

export function Daybook() {
  const [client] = useState(() => new QueryClient({ defaultOptions: {
    queries: { staleTime: 15_000, gcTime: 30 * 60_000, retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 1 },
  } }));
  return <QueryClientProvider client={client}><Workspace /></QueryClientProvider>;
}

function Workspace() {
  const pathname = usePathname();
  const query = useSearchParams().toString();
  const client = useQueryClient();
  const [addOpen, setAddOpen] = useState(false);
  const [quick, setQuick] = useState<QuickKind | null>(null);
  const [feedback, setFeedback] = useState("");
  const [privacyError, setPrivacyError] = useState<unknown>();
  const profileQuery = useApi<Profile>(API + "me/");
  const unauthorized = profileQuery.error instanceof ApiError && [401, 403].includes(profileQuery.error.status);
  const profile = unauthorized ? undefined : profileQuery.data;
  const [view = "", key] = pathname.split("/").filter(Boolean);
  const active = tabFor(pathname);
  const [places, setPlaces] = useState<Record<string, Place>>({});
  if (places[active]?.path !== pathname || places[active].query !== query) setPlaces({ ...places, [active]: { path: pathname, query } });
  const [trail, setTrail] = useState({ active, direction: 0 });
  if (trail.active !== active) {
    const place = (id: string) => tabs.findIndex((tab) => tab.id === id);
    setTrail({ active, direction: Math.sign(place(active) - place(trail.active)) });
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

  if (profileQuery.isPending) return <div className="loading-screen"><Brand /><Spinner /></div>;
  if (!profile && profileQuery.error instanceof ApiError && ![401, 403].includes(profileQuery.error.status)) {
    return <div className="loading-screen"><Brand /><ErrorNote error={profileQuery.error} /><button className="button primary" onClick={() => profileQuery.refetch()}>Retry connection</button></div>;
  }
  if (!profile || ["verify-email", "reset-password"].includes(view)) {
    const initialFlow = view === "verify-email" ? "verify" : view === "reset-password" ? "reset" : "login";
    return <AuthScreen key={pathname} initialFlow={initialFlow} routeKey={key ? decodeURIComponent(key) : undefined}
      onAuthenticated={async () => Boolean((await profileQuery.refetch()).data)} />;
  }

  const today = dayKey(new Date(), profile.timezone);
  const selectQuick = (kind: QuickKind) => { setAddOpen(false); setQuick(kind); };
  async function togglePrivacy() {
    try {
      setPrivacyError(undefined);
      const updated = await write<Profile>(API + "me/", { privacy_mode: !profile!.privacy_mode }, { method: "PATCH" });
      client.setQueryData(["planner", API + "me/"], updated);
    } catch (error) { setPrivacyError(error); }
  }
  const privacyLabel = profile.privacy_mode ? "Show amounts" : "Hide amounts";
  const addButtons = addChoices.map(({ key, label, icon: Icon }) => <button key={key} onClick={() => selectQuick(key)}><Icon size={17} />{label}</button>);
  function panel(path: string) {
    const [route = "", key, detail] = path.split("/").filter(Boolean);
    if (route === "money" || route === "calendar") return <Money profile={profile!} today={today} section={route === "calendar" ? "calendar" : key ?? "accounts"} open={selectQuick} />;
    if (route === "tasks" || route === "projects") return <Planner profile={profile!} today={today}
      section={route === "projects" ? "projects" : key} selected={route === "projects" ? key : detail} open={selectQuick} />;
    if (route === "settings") return <AccountSettings profile={profile!} today={today} onSignOut={signOut} />;
    if (route === "reports") return <Reports profile={profile!} today={today}/>;
    return <Dashboard profile={profile!} today={today} open={selectQuick} onMore={()=>setAddOpen(true)}/>;
  }
  function tabHref(id: string) {
    const { path } = tabs.find((tab) => tab.id === id)!;
    const place = places[id];
    // Return to where this tab was left. Home and the open tab go to their first screen.
    return id === "home" || id === active || !place ? path : place.path + (place.query && "?" + place.query);
  }
  function swipeStart(event: TouchEvent) {
    const { clientX: x, clientY: y } = event.touches[0];
    const blocked = event.touches.length > 1 || x < 24 || x > innerWidth - 24 || (event.target as Element).closest("dialog,.account-rail,.circle-rail,.tabs,.table-wrap,input,textarea,[popover]");
    swipe.current = blocked ? null : { x, y };
  }
  function swipeEnd(event: TouchEvent) {
    const start = swipe.current;
    swipe.current = null;
    if (!start) return;
    const x = event.changedTouches[0].clientX - start.x, y = event.changedTouches[0].clientY - start.y;
    const next = tabs[tabs.findIndex((tab) => tab.id === active) - Math.sign(x)];
    if (next && Math.abs(x) > 70 && Math.abs(x) > Math.abs(y) * 2) navigate(tabHref(next.id));
  }
  return <div className="workspace" data-theme={profile.theme}>
    <main className="main" style={{ "--dir": trail.direction } as CSSProperties} onTouchStart={swipeStart} onTouchEnd={swipeEnd}>
      <ErrorNote error={privacyError} />
      {tabs.map(({ id, path }) => {
        const place = places[id] ?? { path, query: "" };
        return <Activity key={id} mode={id === active || warming ? "visible" : "hidden"}>
          <div className="panel" hidden={id !== active}><PlaceContext value={place}><Boundary path={place.path}>{panel(place.path)}</Boundary></PlaceContext></div>
        </Activity>;
      })}
    </main>
    <nav className="dock" aria-label="Main navigation">
      <span className="dock-indicator" aria-hidden="true" style={{ transform: `translateX(${tabs.findIndex((tab) => tab.id === active) * 100}%)` }}><i key={active} /></span>
      {tabs.map(({ id, name, icon: Icon }) => <AppLink key={id} href={tabHref(id)} aria-label={name} aria-current={id === active ? "page" : undefined}><Icon size={20} strokeWidth={2} /></AppLink>)}
    </nav>
    {addOpen && <Modal title="More" onClose={() => setAddOpen(false)}>
      <div className="add-grid">{addButtons}
        <button onClick={()=>selectQuick("goal")}><PiggyBank size={17}/>Savings goal</button>
        <button onClick={()=>selectQuick("account")}><Wallet size={17}/>Add account</button>
        <button onClick={()=>selectQuick("budget")}><Coins size={17}/>Budget</button>
      </div>
      <div className="toolbar wrap home-more-links">
        <AppLink className="button secondary" href="/money" onClick={()=>setAddOpen(false)}>Money</AppLink>
        <AppLink className="button secondary" href="/tasks" onClick={()=>setAddOpen(false)}>Tasks &amp; projects</AppLink>
        <button className="icon-btn" aria-label={privacyLabel} onClick={togglePrivacy}>{profile.privacy_mode ? <EyeOff size={19}/> : <Eye size={19}/>}</button>
      </div>
    </Modal>}
    {quick && <QuickForm kind={quick} today={today} onClose={() => setQuick(null)} onSaved={() => { setQuick(null); setFeedback("Saved to Daybook"); }} />}
    {feedback && <div className="toast" role="status">{feedback}</div>}
  </div>;
}

/** Runs the hidden tabs once after the open tab has loaded, so their data is ready before the first visit. */
function useWarmTabs(ready: boolean) {
  const [stage, setStage] = useState<"waiting" | "warming" | "done">("waiting");
  const fetching = useIsFetching();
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
