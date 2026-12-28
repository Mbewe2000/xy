"use client";

import { ArrowDownRight, ArrowLeftRight, ArrowUpRight, Banknote, ChevronRight, CircleDollarSign,
  CreditCard, Ellipsis, Landmark, PiggyBank, Plus, Smartphone, Wallet } from "lucide-react";
import { useState } from "react";
import { API, type Page, url, useApi } from "@/lib/api";
import { AppLink } from "@/lib/navigation";
import { cash, dueLabel, niceDay } from "@/lib/format";
import type { Account, Commitment, Goal, Profile, SafeToSpend, Today } from "@/lib/types";
import { SettlementForm, type QuickKind } from "./forms";
import { GoalEmoji } from "./goal-emoji";
import { Card, Empty, ErrorNote, Modal, Spinner } from "./ui";

export function AccountGlyph({ type, size = 20 }: { type: string; size?: number }) {
  const Icon = type === "bank" ? Landmark : type === "mobile_money" ? Smartphone : type === "cash" ? Banknote : Wallet;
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
    {safe.deductions.map((item) => <AppLink className="detail-line" onClick={onClose} key={item.id}
      href={(item.type === "loan" ? "/money/loans" : "/money/bills") + "?focus=" + item.id}><span>{item.label} · {niceDay(item.due)}</span><strong>{formatted(item.amount)}</strong></AppLink>)}
    {safe.reserves.map((item) => <AppLink className="detail-line" onClick={onClose} key={item.id}
      href="/money/goals"><span>{item.label}</span><strong>{formatted(item.amount)}</strong></AppLink>)}
    {safe.warnings.map((warning) => <p key={warning} className="notice">{warning}</p>)}
  </Modal>;
}

/** Dims the decimals of a formatted amount. */
export function Balance({ text }: { text: string }) {
  const point = text.lastIndexOf(".");
  return point < 0 ? <>{text}</> : <>{text.slice(0, point)}<span className="cents">{text.slice(point)}</span></>;
}

const actions = [
  { kind: "income", label: "Income", icon: ArrowUpRight },
  { kind: "expense", label: "Expense", icon: ArrowDownRight },
  { kind: "transfer", label: "Transfer", icon: ArrowLeftRight },
] as const;

export function Dashboard({ profile, today, open, onMore }: {
  profile: Profile; today: string; open: (kind: QuickKind) => void; onMore: () => void;
}) {
  const [details, setDetails] = useState(false);
  const [payment, setPayment] = useState<Commitment | null>(null);
  const snapshot = useApi<Today>(API + "today/", 60_000);
  const accounts = useApi<Page<Account>>(API + "money/accounts/");
  const savings = useApi<Page<Goal>>(url("money/goals/", {kind: "standard"}));
  const active = accounts.data?.results.filter(account => !account.closed_on) ?? [];
  const safe = snapshot.data?.safe_to_spend;
  const account = active.find(account => account.id === safe?.account_id) ?? active[0];
  const available = safe && safe.account_id === account?.id ? safe : undefined;
  const format = (amount: string | number) => cash(amount, profile.currency, profile.privacy_mode);
  const day = snapshot.data?.date ?? today;
  const payments = snapshot.data?.commitments.filter(item => Number(item.amount) < 0).slice(0, 4) ?? [];
  const goal = savings.data?.results[0];
  const progress = goal ? Math.round(Math.min(1, Math.max(0, Number(goal.progress.funded) / Number(goal.target))) * 100) : 0;

  return <div className="reference-home">
    <ErrorNote error={snapshot.error ?? accounts.error ?? savings.error}/>
    <section className="home-balance" aria-label="Account balance">
      <header>
        <span className="home-account-name">{account?.name ?? "Account"}</span>
      </header>
      {accounts.isPending ? <Spinner/> : account ? <div className="balance-figures">
        <strong aria-label={"Account balance " + format(account.balance)}>{format(account.balance)}</strong>
        {available && <button type="button" aria-label={"View Safe to Spend breakdown, " + format(available.daily_amount) + " today"}
          onClick={()=>setDetails(true)}>{format(available.daily_amount)}</button>}
      </div> : <button className="button light" onClick={()=>open("account")}><Plus size={16}/> Add account</button>}
    </section>
    <div className="home-shortcuts" aria-label="Quick actions" role="group">
      {actions.map(({kind,label,icon:Icon})=><button type="button" key={kind} onClick={()=>open(kind)}><span><Icon size={20}/></span>{label}</button>)}
      <button type="button" onClick={onMore}><span><Ellipsis size={21}/></span>More</button>
    </div>
    {goal ? <AppLink href="/money/goals" className="home-goal" aria-label={"Savings goal: " + goal.name}>
      <div className="home-goal-row">{goal.emoji ? <GoalEmoji emoji={goal.emoji}/> : <PiggyBank size={20} aria-hidden="true"/>}
        <div className="row-label"><strong>{goal.name}</strong><small>{format(goal.progress.funded)} / {format(goal.target)}</small></div>
        <div className="goal-numbers">{!profile.privacy_mode && <span>{progress}%</span>}<small>{format(goal.progress.remaining)} left</small></div>
      </div>
      <div className="home-goal-progress" role="progressbar" aria-label={goal.name}
        aria-valuenow={profile.privacy_mode ? undefined : progress}>
        {Array.from({length:40},(_,index)=><i key={index} data-funded={!profile.privacy_mode && index < Math.round(progress*.4)}/>)}
      </div>
    </AppLink> : savings.isPending ? <Spinner/> : <button className="home-goal" onClick={()=>open("goal")}><Plus size={17}/> Add savings goal</button>}
    <Card title="Upcoming payments" className="home-payments" aside={<AppLink className="inline-link" href="/money/bills">View all <ChevronRight size={15}/></AppLink>}>
      {snapshot.isPending ? <Spinner/> : payments.length ? payments.map(item=><button className="record-row row-button" key={item.id} onClick={()=>setPayment(item)}>
        <span className="tile-icon small">{item.type === "loan" ? <CircleDollarSign size={18}/> : <CreditCard size={18}/>}</span>
        <span className="row-label"><strong>{item.label}</strong><small>{item.due < day ? "Overdue ? " : ""}{dueLabel(item.due,day)}</small></span>
        <span className="line-amount">{format(Math.abs(Number(item.amount)))}</span>
      </button>) : <Empty text="No payments due this week."/>}
    </Card>
    {details && available && <SpendingDetails safe={available} formatted={format} onClose={()=>setDetails(false)}/>}
    {payment && <SettlementForm item={payment} today={day} onClose={()=>setPayment(null)}/>}
  </div>;
}
