"use client";

import { QueryClient, QueryClientProvider, useQueryClient } from "@tanstack/react-query";
import { ArrowDownLeft, ArrowRightLeft, ArrowUpRight, CalendarDays, ChartNoAxesCombined, ChevronDown,
  CircleHelp, ClipboardCheck, Eye, EyeOff, FolderKanban, House, LogOut, Menu, Plus, Search, Settings,
  Wallet, X } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { API, AUTH, ApiError, read, url, useApi, write } from "@/lib/api";
import { dayKey, human } from "@/lib/format";
import type { Profile } from "@/lib/types";
import { AuthScreen, Brand } from "./auth";
import { Dashboard } from "./dashboard";
import { Money } from "./money";
import { Planner } from "./planner";
import { Reports } from "./reports";
import { AccountSettings } from "./settings";
import { QuickForm, type QuickKind } from "./forms";
import { Action, Empty, ErrorNote, Field, Modal, Spinner } from "./ui";

const primary = [
  { path: "/", name: "Today", icon: House }, { path: "/money", name: "Money", icon: Wallet },
  { path: "/tasks", name: "Tasks & projects", icon: ClipboardCheck },
  { path: "/calendar", name: "Calendar", icon: CalendarDays }, { path: "/reports", name: "Reports", icon: ChartNoAxesCombined },
];
const addChoices: { key: QuickKind; label: string; icon: typeof Plus }[] = [
  { key: "expense", label: "Expense", icon: ArrowUpRight }, { key: "income", label: "Income", icon: ArrowDownLeft },
  { key: "transfer", label: "Transfer", icon: ArrowRightLeft }, { key: "bill", label: "Bill or subscription", icon: Wallet },
  { key: "loan", label: "Loan", icon: CircleHelp }, { key: "task", label: "Task", icon: ClipboardCheck },
  { key: "project", label: "Project", icon: FolderKanban }, { key: "savings-project", label: "Savings project", icon: Wallet },
  { key: "event", label: "Calendar event", icon: CalendarDays },
];

export function Daybook() {
  const [client] = useState(() => new QueryClient({ defaultOptions: {
    queries: { staleTime: 15_000, retry: (count, error) => !(error instanceof ApiError && error.status < 500) && count < 1 },
  } }));
  return <QueryClientProvider client={client}><Workspace /></QueryClientProvider>;
}

function Workspace() {
  const pathname = usePathname();
  const router = useRouter();
  const client = useQueryClient();
  const [navOpen, setNavOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [quick, setQuick] = useState<QuickKind | null>(null);
  const [feedback, setFeedback] = useState("");
  const [privacyError, setPrivacyError] = useState<unknown>();
  const profileQuery = useApi<Profile>(API + "me/");
  const unauthorized = profileQuery.error instanceof ApiError && [401, 403].includes(profileQuery.error.status);
  const profile = unauthorized ? undefined : profileQuery.data;
  const [route = "", key, detail] = pathname.split("/").filter(Boolean);
  const view = route === "projects" ? "tasks" : route;

  useEffect(() => {
    function shortcut(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k" && profile) {
        event.preventDefault(); setSearchOpen(true);
      }
    }
    addEventListener("keydown", shortcut);
    return () => removeEventListener("keydown", shortcut);
  }, [profile]);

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
    router.replace("/");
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
  const person = profile.first_name || profile.username;
  const selectQuick = (kind: QuickKind) => { setAddOpen(false); setQuick(kind); };
  const current = primary.find((item) => item.path === "/" + view)?.name ?? (view === "settings" ? "Settings" : "Today");
  return <div className="workspace" data-theme={profile.theme}>
    {navOpen && <button className="nav-shade" aria-label="Close navigation" onClick={() => setNavOpen(false)} />}
    <aside className={"sidebar" + (navOpen ? " opened" : "")}>
      <Link href="/" className="brand-link" onClick={() => setNavOpen(false)}><Brand /></Link>
      <nav aria-label="Main navigation" className="side-nav">{primary.map(({ path, name, icon: Icon }) => {
        const current = path === "/" ? !view : path === "/" + view;
        return <Link key={path} href={path} aria-current={current ? "page" : undefined} className={current ? "active" : ""}
          onClick={() => setNavOpen(false)}><Icon size={19} strokeWidth={1.9} />{name}</Link>;
      })}</nav>
      <div className="side-bottom">
        <Link href="/settings" className={"settings-link" + (view === "settings" ? " active" : "")} onClick={() => setNavOpen(false)}><Settings size={18} />Settings</Link>
        <div className="sidebar-person"><span className="avatar">{person.slice(0, 1).toUpperCase()}</span><div><strong>{person}</strong><small>Personal workspace</small></div>
          <Action className="icon-btn" run={signOut}><LogOut size={16} /><span className="sr-only">Sign out</span></Action></div>
      </div>
    </aside>
    <section className="workspace-main">
      <header className="topbar">
        <div className="row"><button className="icon-btn mobile-menu" aria-label="Open navigation" onClick={() => setNavOpen(!navOpen)}>{navOpen ? <X size={20} /> : <Menu size={21} />}</button><span className="crumb">Workspace</span><span className="crumb-divider">/</span><strong>{current}</strong></div>
        <div className="top-actions">
          <button className="search-trigger" onClick={() => setSearchOpen(true)}><Search size={17} /><span>Search</span><kbd>Ctrl K</kbd></button>
          <button className="icon-btn privacy" aria-label={profile.privacy_mode ? "Show amounts" : "Hide amounts"} title={profile.privacy_mode ? "Show amounts" : "Hide amounts"} onClick={async () => {
            try { setPrivacyError(undefined); const updated = await write<Profile>(API + "me/", { privacy_mode: !profile.privacy_mode }, { method: "PATCH" }); client.setQueryData(["planner", API + "me/"], updated); }
            catch (error) { setPrivacyError(error); }
          }}>{profile.privacy_mode ? <EyeOff size={19} /> : <Eye size={19} />}</button>
          <div className="add-control"><button className="button primary" aria-expanded={addOpen} onClick={() => setAddOpen(!addOpen)}><Plus size={17} /> Add new <ChevronDown size={14} /></button>
            {addOpen && <><button className="menu-scrim" aria-label="Close Add new" onClick={() => setAddOpen(false)} /><div className="add-menu">{addChoices.map(({ key, label, icon: Icon }) => <button key={key} onClick={() => selectQuick(key)}><Icon size={17} />{label}</button>)}</div></>}
          </div>
        </div>
      </header>
      <main className="main">
        <ErrorNote error={privacyError} />
        {view === "money" ? <Money profile={profile} today={today} section={key ?? "accounts"} open={selectQuick} /> :
          ["tasks", "calendar"].includes(view) ? <Planner profile={profile} today={today} page={view}
            section={route === "projects" ? "projects" : key} selected={route === "projects" ? key : detail} open={selectQuick} /> :
          view === "reports" ? <Reports profile={profile} today={today} /> :
          view === "settings" ? <AccountSettings profile={profile} today={today} onSignOut={signOut} /> :
          <Dashboard profile={profile} today={today} open={selectQuick} />}
      </main>
    </section>
    <nav className="mobile-nav" aria-label="Mobile navigation">{primary.filter(({ path }) => path !== "/reports").map(({ path, name, icon: Icon }, index) =>
      <Link key={path} style={{ gridColumn: index > 1 ? index + 2 : index + 1 }} href={path} aria-current={path === (view ? "/" + view : "/") ? "page" : undefined}><Icon size={19} /><span>{path === "/tasks" ? "Tasks" : name}</span></Link>
    )}<button aria-label="Add item" onClick={() => setAddOpen(!addOpen)}><Plus size={23} /></button></nav>
    {quick && <QuickForm kind={quick} today={today} onClose={() => setQuick(null)} onSaved={() => { setQuick(null); setFeedback("Saved to Daybook"); }} />}
    {searchOpen && <SearchModal onClose={() => setSearchOpen(false)} />}
    {feedback && <div className="toast" role="status">{feedback}</div>}
  </div>;
}

type SearchResults = Record<"tasks" | "projects" | "transactions" | "billers", { id: string; label: string }[]>;
const searchTargets = { tasks: "/tasks", projects: "/tasks/projects", transactions: "/money/transactions", billers: "/money/bills" };

function SearchModal({ onClose }: { onClose: () => void }) {
  const [input, setInput] = useState("");
  const [search, setSearch] = useState("");
  useEffect(() => { const timer = setTimeout(() => setSearch(input.trim()), 200); return () => clearTimeout(timer); }, [input]);
  const result = useApi<SearchResults>(search.length >= 2 ? url("search/", { q: search }) : null);
  return <Modal title="Search Daybook" onClose={onClose}><Field label="Search your records"><input placeholder="Try groceries or a project name" value={input} onChange={(e) => setInput(e.target.value)} /></Field>
    <ErrorNote error={result.error} />{search.length >= 2 && result.isPending && <Spinner />}
    {result.data && (Object.values(result.data).some((items) => items.length) ? Object.entries(result.data).map(([group, items]) =>
      items.length > 0 && <div className="search-group" key={group}><h3>{human(group)}</h3>{items.map((item) => {
        const target = searchTargets[group as keyof SearchResults];
        const href = group === "projects" ? target + "/" + item.id : target + "?focus=" + item.id;
        return <Link key={item.id} onClick={onClose} href={href}>{item.label || "Untitled"}</Link>;
      })}</div>) : <Empty text="No matching records." />)}
  </Modal>;
}
