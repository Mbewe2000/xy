"use client";

import { CalendarDays, ChevronRight, ClipboardList, Plus } from "./icons";
import { useState } from "react";
import { API, type Page, url, useApi } from "@/lib/api";
import { AppLink } from "./navigation";
import { cash, dueLabel } from "@/lib/format";
import type { Commitment, Goal, Profile, Project, Task, Today } from "@/lib/types";
import { SpendingBreakdown } from "./spending-breakdown";
import { PaymentRow } from "./payment-row";
import { useAccounts } from "./forms";
import { HomeShortcuts, type QuickAction } from "./quick-actions";
import { GoalEmoji } from "./goal-emoji";
import { Card, Empty, ErrorNote, Modal, Skeleton, Status } from "./ui";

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

export function Dashboard({ profile, today, open }: {
  profile: Profile; today: string; open: (action: QuickAction) => void;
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
  const balance = available?.balance ?? account?.balance;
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
        <strong aria-label={"Account balance " + format(balance)}>{format(balance)}</strong>
        {available && <button type="button" aria-label={"View Safe to Spend breakdown, " + format(available.daily_amount) + " today"}
          onClick={()=>setDetails(true)}>{format(available.daily_amount)}</button>}
      </div> : <button className="button light" onClick={()=>open("account")}><Plus size={16}/> Add account</button>}
    </section>
    <HomeShortcuts onSelect={open}/>
    {goal ? <AppLink href="/settings/goals" className="home-goal" aria-label={"Savings goal: " + goal.name}>
      <div className="home-goal-row"><GoalEmoji emoji={goal.emoji}/>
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
    {details && available && <Modal title="Safe to spend today" onClose={() => setDetails(false)}>
      <SpendingBreakdown safe={available} account={account} profile={profile} onNavigate={() => setDetails(false)}/>
    </Modal>}
  </div>;
}
