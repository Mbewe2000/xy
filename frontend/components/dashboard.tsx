"use client";

import { ArrowDownRight, ArrowLeftRight, ArrowUpRight, CalendarDays, ChevronRight,
  ClipboardList, Ellipsis, Plus } from "./icons";
import { useState } from "react";
import { API, type Page, url, useApi } from "@/lib/api";
import { AppLink } from "@/lib/navigation";
import { cash, dueLabel, monthRange, niceDay, shiftDay } from "@/lib/format";
import type { CashFlow, Commitment, Goal, Profile, Project, SafeToSpend, Task, Today } from "@/lib/types";
import { PaymentRow } from "./payment-row";
import { type QuickKind, useAccounts } from "./forms";
import { MoneyIcon } from "./money-icon";
import { GoalEmoji } from "./goal-emoji";
import { Card, Empty, ErrorNote, Modal, Skeleton, Status } from "./ui";

export function SpendingChart({ from, to, series, formatter }: {
  from:string; to:string; series:CashFlow["series"]; formatter:(amount:number)=>string;
}) {
  const length = (Date.parse(to) - Date.parse(from)) / 86400000 + 1;
  const unit = length <= 10 ? "Daily" : length <= 70 ? "Weekly" : "Monthly";
  const columns = [];
  let index = 0;
  // The API returns ordered activity days. Include empty periods and partial weeks.
  for (let start = from; start <= to;) {
    const end = unit === "Monthly" ? monthRange(start.slice(0,7)).to : shiftDay(start, unit === "Weekly" ? 6 : 0);
    let amount = 0;
    while (index < series.length && series[index].date <= end) {
      amount += Number(series[index++].expenses);
    }
    const label = unit === "Monthly" ? niceDay(start, {month:"short"}) :
      unit === "Weekly" ? niceDay(start, {day:"numeric",month:"numeric"}) : niceDay(start, {weekday:"short"});
    columns.push({start, label, amount});
    if (end >= to) break;
    start = shiftDay(end, 1);
  }
  const highest = Math.max(...columns.map(col => col.amount), 1);
  return <Card title={unit + " expenses"} className="stacked">
    <div className="spending-chart" role="img" aria-label={columns.map(col => niceDay(col.start) + ": " + formatter(col.amount)).join(", ")}>
    <div className="chart-lines"><i /><i /><i /><i /></div>
    {columns.map(({start, label, amount}, i) => (
      <div className="chart-column" key={start}>
        <div className="bar-area"><div title={formatter(amount)} className={"bar" + (i === columns.length - 1 ? " current" : "")}
          style={{ height: (amount ? Math.max(3, amount / highest * 88) : 0) + "%" }} /></div>
        <span>{label}</span>
      </div>
    ))}
    </div>
  </Card>;
}

function SpendingDetails({ safe, formatted, onClose }: { safe: SafeToSpend; formatted: (n: string | number) => string; onClose: () => void }) {
  return <Modal title="Safe to spend breakdown" onClose={onClose}>
    <p className="muted form-intro">{safe.days_left} days left through {niceDay(safe.end)}.</p>
    <div className="detail-summary">{[["Posted balance", safe.balance], ["Upcoming commitments", safe.committed], ["Protected savings", safe.protected_savings], ["Available this cycle", safe.available], ["Spent today", safe.spent_today]].map(([label, value]) =>
      <div key={label} className="detail-line"><span>{label}</span><strong>{formatted(value)}</strong></div>)}</div>
    {safe.deductions.map((item) => <AppLink className="detail-line" onClick={onClose} key={item.id}
      href={(item.type === "loan" ? "/settings/loans" : "/settings/bills") + "?focus=" + item.id}><span>{item.label} · {niceDay(item.due)}</span><strong>{formatted(item.amount)}</strong></AppLink>)}
    {safe.reserves.map((item) => <AppLink className="detail-line" onClick={onClose} key={item.id}
      href="/settings/goals"><span>{item.label}</span><strong>{formatted(item.amount)}</strong></AppLink>)}
    {safe.warnings.map((warning) => <p key={warning} className="notice">{warning}</p>)}
  </Modal>;
}

const actions = [
  { kind: "income", label: "Income", icon: ArrowUpRight },
  { kind: "expense", label: "Expense", icon: ArrowDownRight },
  { kind: "transfer", label: "Transfer", icon: ArrowLeftRight },
] as const;

function HomeTaskCard({ data, loading, day, onAdd }: {
  data?: Today; loading: boolean; day: string; onAdd: () => void;
}) {
  const priorities = new Set(data?.priorities);
  const scheduled = data?.tasks.filter(task => !task.completed_at)
    .sort((a, b) => a.due.localeCompare(b.due)) ?? [];
  const next = scheduled.find(task => priorities.has(task.id)) ?? scheduled[0];
  const useInbox = Boolean(data && !next);
  const inbox = useApi<Page<Task>>(useInbox ? url("tasks/", { view: "inbox" }) : null);
  const nextInbox = inbox.data?.results[0];
  const details = useApi<Task>(next ? API + "tasks/" + next.id + "/" : null);
  const task = next ?? nextInbox;
  const project = useApi<Project>(task?.project_id ? API + "projects/" + task.project_id + "/" : null);
  const priority = ["", "Low priority", "Normal priority", "High priority"][(next ? details.data : nextInbox)?.priority ?? 0];
  const overdue = Boolean(task?.due && task.due < day);

  return <Card title="Next task" className="home-task"
    aside={<AppLink href="/tasks" className="inline-link">View tasks <ChevronRight size={15}/></AppLink>}>
    <ErrorNote error={inbox.error} />
    {loading || (useInbox && inbox.isPending) ? <Skeleton/> : task ? (
      <AppLink className="record-row" href={"/tasks?focus=" + task.id}>
        <ClipboardList size={21} aria-hidden="true"/>
        <span className="row-label">
          <strong>{next?.label ?? nextInbox?.title}</strong>
          <small>{overdue ? "Overdue · " : ""}{dueLabel(task.due, day)}{project.data?.title && " · " + project.data.title}</small>
        </span>
        {priorities.has(task.id) ? <Status label="Daily priority"/> : priority ? <Status label={priority}/> : null}
        <ChevronRight size={16} aria-hidden="true"/>
      </AppLink>
    ) : !inbox.error && <button className="button secondary" type="button" onClick={onAdd}><Plus size={16}/> Add task</button>}
  </Card>;
}

export function Dashboard({ profile, today, open, onMore }: {
  profile: Profile; today: string; open: (kind: QuickKind) => void; onMore: () => void;
}) {
  const [details, setDetails] = useState(false);
  const snapshot = useApi<Today>(API + "today/", 60_000);
  const accounts = useAccounts();
  const savings = useApi<Page<Goal>>(url("money/goals/", {kind: "standard"}));
  const credit = useApi<{ owed_to_me: string }>(API + "money/loans/totals/");
  const active = accounts.data?.results.filter(account => !account.closed_on) ?? [];
  const safe = snapshot.data?.safe_to_spend;
  const account = active.find(account => account.id === safe?.account_id) ?? active[0];
  const available = safe && safe.account_id === account?.id ? safe : undefined;
  const format = (amount: string | number) => cash(amount, profile.currency, profile.privacy_mode);
  const day = snapshot.data?.date ?? today;
  const payments = snapshot.data?.commitments.filter(item => Number(item.amount) < 0) ?? [];
  const dueBills = payments.filter(item => item.type === "occurrence" && item.due <= day);
  const upcomingPayments = payments.filter(item => item.type === "loan" || item.due > day).slice(0, 4);
  const accountMap = new Map(accounts.data?.results.map(row => [row.id, row]));
  const paymentRow = (item: Commitment) => <PaymentRow key={item.id + ":" + item.amount} item={item}
    profile={profile} today={day} account={item.account_id ? accountMap.get(item.account_id) : undefined}/>;
  const goal = savings.data?.results[0];
  const progress = goal ? Math.round(Math.min(1, Math.max(0, Number(goal.progress.funded) / Number(goal.target))) * 100) : 0;

  return <div className="reference-home">
    <ErrorNote error={snapshot.error ?? accounts.error ?? savings.error}/>
    <section className="home-balance" aria-label="Account balance">
      <header>
        <span className="home-account-name">{account?.name ?? "Account"}</span>
        <AppLink href="/calendar" className="home-calendar" aria-label="Calendar"><CalendarDays size={19}/></AppLink>
      </header>
      {accounts.isPending ? <Skeleton shape="balance"/> : account ? <div className="balance-figures">
        <strong aria-label={"Account balance " + format(account.balance)}>{format(account.balance)}</strong>
        {available && <button type="button" aria-label={"View Safe to Spend breakdown, " + format(available.daily_amount) + " today"}
          onClick={()=>setDetails(true)}>{format(available.daily_amount)}</button>}
      </div> : <button className="button light" onClick={()=>open("account")}><Plus size={16}/> Add account</button>}
    </section>
    <div className="home-shortcuts" aria-label="Quick actions" role="group">
      {actions.map(({kind,label,icon:Icon})=><button type="button" key={kind} onClick={()=>open(kind)}><span><Icon size={20}/></span>{label}</button>)}
      <button type="button" onClick={onMore}><span><Ellipsis size={21}/></span>More</button>
    </div>
    {goal ? <AppLink href="/settings/goals" className="home-goal" aria-label={"Savings goal: " + goal.name}>
      <div className="home-goal-row">{goal.emoji ? <GoalEmoji emoji={goal.emoji}/> : <MoneyIcon name="savings"/>}
        <div className="row-label"><strong>{goal.name}</strong><small>{format(goal.progress.funded)} / {format(goal.target)}</small></div>
        <div className="goal-numbers">{!profile.privacy_mode && <span>{progress}%</span>}<small>{format(goal.progress.remaining)} left</small></div>
      </div>
      <div className="home-goal-progress" role="progressbar" aria-label={goal.name}
        aria-valuenow={profile.privacy_mode ? undefined : progress}>
        {Array.from({length:40},(_,index)=><i key={index} data-funded={!profile.privacy_mode && index < Math.round(progress*.4)}/>)}
      </div>
    </AppLink> : savings.isPending ? <Skeleton/> : <button className="home-goal" onClick={()=>open("goal")}><Plus size={17}/> Add savings goal</button>}
    {(snapshot.data || snapshot.isPending) && <Card title="Bills due today or overdue" className="home-due-bills">
      {snapshot.isPending ? <Skeleton/> : dueBills.length ? dueBills.map(paymentRow) : <Empty text="No bills or subscriptions due today or overdue."/>}
    </Card>}
    <Card title="Upcoming payments" className="home-payments" aside={<AppLink className="inline-link" href="/settings/bills">View all <ChevronRight size={15}/></AppLink>}>
      {snapshot.isPending ? <Skeleton/> : upcomingPayments.length ? upcomingPayments.map(paymentRow) : <Empty text="No other payments due this week."/>}
    </Card>
    <Card title="Credit" className="home-credit" aside={<AppLink className="inline-link" href="/settings/loans">View loans <ChevronRight size={15}/></AppLink>}>
      <ErrorNote error={credit.error}/>
      {credit.isPending ? <Skeleton/> : credit.data && (Number(credit.data.owed_to_me) > 0 ?
        <div className="detail-line"><span>Owed to you</span><strong>{format(credit.data.owed_to_me)}</strong></div> :
        <Empty text="No money owed to you."/>)}
    </Card>
    {(snapshot.data || snapshot.isPending) && <HomeTaskCard data={snapshot.data} loading={snapshot.isPending} day={day} onAdd={()=>open("task")}/>}
    {details && available && <SpendingDetails safe={available} formatted={format} onClose={()=>setDetails(false)}/>}
  </div>;
}
