"use client";

import { ArrowDownLeft, ArrowRight, ArrowUpRight, Banknote, CalendarDays, ChartNoAxesCombined, ChevronRight, Circle, CircleCheckBig,
  CircleDollarSign, CreditCard, Landmark, ListTodo, Plus, Smartphone, Wallet } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { API, type Page, read, url, useApi, useRefresh, write } from "@/lib/api";
import { cash, dueLabel, human, niceDay } from "@/lib/format";
import type { Account, CalendarItem, Commitment, Profile, SafeToSpend, Task, Today } from "@/lib/types";
import { SettlementForm, type QuickKind } from "./forms";
import { Action, Card, Empty, ErrorNote, Field, Modal, Select, Spinner, Status } from "./ui";

export function AccountGlyph({ type, size = 20 }: { type: string; size?: number }) {
  const Icon = type === "bank" || type === "deposit_institution" ? Landmark : type === "mobile_money" ? Smartphone : type === "cash" ? Banknote : Wallet;
  return <Icon size={size} strokeWidth={1.8} />;
}

export function SpendingChart({ days, values, formatter }: { days: string[]; values: Record<string, number>; formatter: (amount: number) => string }) {
  const highest = Math.max(...days.map((day) => values[day] ?? 0), 1);
  return <div className="spending-chart" role="img" aria-label={days.map((day) => niceDay(day) + ": " + formatter(values[day] ?? 0)).join(", ")}>
    <div className="chart-lines"><i /><i /><i /><i /></div>
    {days.map((day, index) => (
      <div className="chart-column" key={day}>
        <div className="bar-area"><div title={formatter(values[day] ?? 0)} className={"bar" + (index === days.length - 1 ? " current" : "")}
          style={{ height: Math.max(3, ((values[day] ?? 0) / highest) * 88) + "%" }} /></div>
        <span>{niceDay(day, { weekday: "short" })}</span>
      </div>
    ))}
  </div>;
}

function SpendingDetails({ safe, formatted, onClose }: { safe: SafeToSpend; formatted: (n: string | number) => string; onClose: () => void }) {
  return <Modal title="Safe to spend breakdown" onClose={onClose}>
    <p className="muted form-intro">{safe.days_left} days left through {niceDay(safe.end)}.</p>
    <div className="detail-summary">{[["Posted balance", safe.balance], ["Upcoming commitments", safe.committed], ["Protected savings", safe.protected_savings], ["Available this cycle", safe.available], ["Spent today", safe.spent_today]].map(([label, value]) =>
      <div key={label} className="detail-line"><span>{label}</span><strong>{formatted(value)}</strong></div>)}</div>
    {safe.deductions.map((item) => <Link className="detail-line" onClick={onClose} key={item.id}
      href={(item.type === "loan" ? "/money/loans" : "/money/bills") + "?focus=" + item.id}><span>{item.label} · {niceDay(item.due)}</span><strong>{formatted(item.amount)}</strong></Link>)}
    {safe.reserves.map((item) => <Link className="detail-line" onClick={onClose} key={item.id}
      href="/money/goals"><span>{item.label}</span><strong>{formatted(item.amount)}</strong></Link>)}
    {safe.warnings.map((warning) => <p key={warning} className="notice">{warning}</p>)}
  </Modal>;
}

export function Dashboard({ profile, today, open }: { profile: Profile; today: string; open: (kind: QuickKind) => void }) {
  const [selected, setSelected] = useState("");
  const [details, setDetails] = useState(false);
  const [payment, setPayment] = useState<Commitment | null>(null);
  const snapshot = useApi<Today>(url("today/", { account_id: selected }), 60_000);
  const day = snapshot.data?.date ?? today;
  const accounts = useApi<Page<Account>>(API + "money/accounts/");
  const refresh = useRefresh();
  const safe = snapshot.data?.safe_to_spend;
  const formatter = (amount: number | string, digits = 2) => cash(amount, profile.currency, profile.privacy_mode, digits);
  const activeAccounts = accounts.data?.results.filter((account) => !account.closed_on) ?? [];
  const paymentRows = snapshot.data?.commitments.filter((commitment) => Number(commitment.amount) < 0).slice(0, 4) ?? [];
  const todayTasks = snapshot.data?.tasks.filter((task) => task.due <= day) ?? [];
  const displayTasks = [...todayTasks].sort((a, b) => Number(!!a.completed_at) - Number(!!b.completed_at)).slice(0, 4);
  const done = todayTasks.filter((task) => task.completed_at).length;
  const name = profile.first_name || profile.username;
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: profile.timezone, hour: "numeric", hourCycle: "h23" }).format(new Date()));
  const greeting = hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  async function toggle(task: CalendarItem) {
    const path = API + "tasks/" + task.id + "/";
    const record = await read<Task>(path);
    if (record.frequency === "once" || !task.original_due) {
      await write(path, { completed: !task.completed_at }, { method: "PATCH" });
    } else {
      await write(path + "occurrence/", { original_due: task.original_due, completed: !task.completed_at });
    }
    await refresh();
  }

  return <>
    <div className="dashboard-intro">
      <div><p className="today-date"><CalendarDays size={15} />{niceDay(day, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
        <h1>{greeting}, {name}<span>.</span></h1><p>Here’s what’s happening with your money and plans.</p></div>
      <button className="button secondary quick-expense" onClick={() => open("expense")}><Plus size={17} /> Add expense</button>
    </div>
    <ErrorNote error={snapshot.error ?? accounts.error} />
    <section className="spending-hero">
      <div className="hero-rings" aria-hidden="true"><i/><i/><i/><i/></div>
      <div className="hero-top"><div className="hero-label"><span><Wallet size={19} /></span> Safe to Spend</div>
        {activeAccounts.length > 0 && (safe || selected) && <FieldlessSelect accounts={activeAccounts} value={safe?.account_id ?? selected} onChange={setSelected} />}
      </div>
      {snapshot.isPending ? <div className="hero-loading"><Spinner /></div> : safe ? <>
        <div className="hero-value">{formatter(safe.daily_amount)} <small>/ day</small></div>
        <p className="hero-text">{safe.days_left} {safe.days_left === 1 ? "day" : "days"} left in this cycle
          <span>·</span> Through {niceDay(safe.end)}</p>
        <div className="hero-bottom"><div><span>Available this cycle</span><strong>{formatter(safe.available)}</strong></div>
          <div><span>Spent today</span><strong>{formatter(safe.spent_today)}</strong></div>
          <button onClick={() => setDetails(true)} aria-label="View Safe to Spend breakdown" title="View breakdown"><ArrowUpRight size={19} /></button></div>
        {Number(safe.shortfall) > 0 && <p className="hero-warning">Commitments exceed available funds by {formatter(safe.shortfall)}.</p>}
        {safe.warnings.length > 0 && <p className="hero-warning">{safe.warnings[0]}</p>}
      </> : <><h2 className="hero-empty">Start with an account</h2><p className="hero-text">Add your balance to calculate how much you can spend.</p>
        <button className="button light" onClick={() => open("account")}><Plus size={16} /> Add account</button></>}
    </section>
    <section className="account-section">
      <header className="section-label"><h2>Your accounts</h2><Link href="/money" className="inline-link">View accounts <ArrowRight size={15} /></Link></header>
      <div className="account-grid">{activeAccounts.slice(0, 3).map((account, index) => <button key={account.id}
        className={"account-summary" + (account.id === safe?.account_id ? " selected" : "")} onClick={() => setSelected(account.id)}>
        <span className={"tile-icon tint-" + index}><AccountGlyph type={account.type} /></span><span><span className="account-name">{account.name}</span>
        <small>{human(account.type)}</small></span><strong>{formatter(account.balance)}</strong></button>)}
        {accounts.isPending ? <Spinner /> : !activeAccounts.length && <button className="button secondary" onClick={() => open("account")}><Plus size={16} /> Add account</button>}
      </div>
    </section>
    <div className="detail-grid">
      <Card title="Upcoming payments" aside={<Link className="inline-link" href="/money/bills">View all <ChevronRight size={15} /></Link>}>
        {snapshot.isPending ? <Spinner /> : paymentRows.length ? paymentRows.map((item) => <button className="record-row row-button" key={item.id} onClick={() => setPayment(item)}>
          <span className={"tile-icon small " + (item.type === "loan" ? "tint-1" : "tint-0")}>{item.type === "loan" ? <CircleDollarSign size={18} /> : <CreditCard size={18} />}</span>
          <span className="row-label"><strong>{item.label}</strong><small>{dueLabel(item.due, day)}{item.due < day ? " · Overdue" : ""}</small></span>
          <span className="line-amount">{formatter(Math.abs(Number(item.amount)))}</span>
        </button>) : <Empty text="No payments due this week." />}
      </Card>
      <Card title="Today’s tasks" aside={<Link className="inline-link" href="/tasks">View tasks <ChevronRight size={15} /></Link>}>
        {todayTasks.length > 0 && <div className="task-progress"><span>{done} of {todayTasks.length} complete</span>
          <progress value={done} max={todayTasks.length} aria-label="Tasks completed today"/></div>}
        {snapshot.isPending ? <Spinner /> : displayTasks.length ? displayTasks.map((task) => <div className="record-row" key={task.id + ":" + task.original_due}>
          <Action className={"check-control" + (task.completed_at ? " checked" : "")} run={() => toggle(task)}>
            {task.completed_at ? <CircleCheckBig size={20} /> : <Circle size={20} />}<span className="sr-only">{task.completed_at ? "Reopen " : "Complete "}{task.label}</span></Action>
          <span className={"row-label" + (task.completed_at ? " completed" : "")}><strong>{task.label}</strong><small>{dueLabel(task.due, day)}</small></span>
          {snapshot.data?.priorities.includes(task.id) && <Status tone="lilac" label="Priority" />}
        </div>) : <Empty text="No tasks due today." />}
        <button className="text-button add-row" onClick={() => open("task")}><Plus size={16} /> Add a task</button>
      </Card>
    </div>
    <footer className="dashboard-footer"><span><ListTodo size={14} /> Daybook</span><Link href="/reports"><ChartNoAxesCombined size={14} /> Reports</Link></footer>
    {details && safe && <SpendingDetails safe={safe} formatted={formatter} onClose={() => setDetails(false)} />}
    {payment && <SettlementForm item={payment} today={day} onClose={() => setPayment(null)} />}
  </>;
}
function FieldlessSelect({ accounts, value, onChange }: { accounts: Account[]; value: string; onChange: (item: string) => void }) {
  return <div className="hero-selector"><Field label="Spending account">
    <Select options={accounts.map((account) => ({ value: account.id, label: account.name }))} value={value || accounts[0].id} onChange={onChange} />
  </Field></div>;
}
