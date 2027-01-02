"use client";

import { useEffect, useRef, useState } from "react";
import { API, url, useApi, useCollection, useRefresh, write } from "@/lib/api";
import { cash, human, monthRange, shiftDay } from "@/lib/format";
import type { Account, Budget, Category, Commitment, Entry, Goal, Loan, Occurrence, Profile, Project, Provider, Task } from "@/lib/types";
import { GoalEmoji, GoalEmojiPicker } from "./goal-emoji";
import { MoneyIcon } from "./money-icon";
import { useAccounts, useHomeAccount } from "./home-account";
import { Numpad } from "./numpad";
import { ProviderLogo } from "./provider-logo";
import { useFeedback } from "./success-feedback";
import { Empty, ErrorNote, Field, Form, Modal, Select, Skeleton, nullable, str } from "./ui";

export type QuickKind = "expense" | "income" | "transfer" | "bill" | "loan" | "task" | "project" | "event" | "account" | "category" | "budget" | "goal" | "savings-project";

export const ACCOUNT_TYPES = ["bank", "mobile_money", "cash", "other"];
export const FREQUENCIES = ["once", "daily", "weekly", "fortnightly", "monthly", "quarterly", "annually"];
const labels: Record<QuickKind, string> = {
  expense: "Add expense", income: "Add income", transfer: "Record transfer", bill: "Bill or subscription",
  loan: "Add loan", task: "Add task", project: "Add project", event: "Add event", account: "Add account",
  category: "Add category", budget: "Create budget", goal: "Create goal", "savings-project": "New savings project",
};
export const opts = (values: string[]) => values.map((value) => ({ value, label: human(value) }));
export const accountChoices = (rows?: Account[]) => (rows ?? []).filter((row) => !row.closed_on).map((row) => ({ value: row.id, label: row.name, icon: row.provider_key ? <ProviderLogo providerKey={row.provider_key}/> : undefined }));
export function categoryChoices(rows: Category[] = []) {
  const names = new Map(rows.map(({id,name})=>[id,name]));
  return rows.map(row=>({value:row.id,label:row.parent && names.has(row.parent) ? names.get(row.parent)+" / "+row.name : row.name}))
    .sort((a,b)=>a.label.localeCompare(b.label));
}

export { useAccounts } from "./home-account";
export function useCategories(enabled = true) { return useCollection<Category>(enabled ? API + "money/categories/" : null); }

export function AccountField({ accounts, label = "Account", name = "account", value, required = true }: {
  accounts: {value: string; label: string}[]; label?: string; name?: string; value?: string; required?: boolean;
}) {
  return <Field label={label}><Select name={name} options={accounts} placeholder="Choose account" required={required}
    defaultValue={value} autoSelectSingle={value===undefined} /></Field>;
}
export function useProfile() { return useApi<Profile>(API + "me/").data; }

export function Amount({ name = "amount", label = "Amount", defaultValue, required = true, signed = false }: {
  name?: string; label?: string; defaultValue?: string; required?: boolean; signed?: boolean;
}) {
  return <Field label={label}><input name={name} type="number" step="0.01" min={signed ? undefined : 0}
    inputMode={signed ? "text" : "decimal"} placeholder="0.00" defaultValue={defaultValue} required={required}/></Field>;
}

export function DateField({ name = "date", label = "Date", defaultValue, required = true, wide = false }: {
  name?: string; label?: string; defaultValue?: string; required?: boolean; wide?: boolean;
}) { return <Field label={label} wide={wide}><input name={name} type="date" defaultValue={defaultValue} required={required} /></Field>; }

export function BudgetOptions({ budget, today }: { budget?: Budget; today: string }) {
  return <>
    <DateField name="due" label="End date" defaultValue={budget?.end ?? monthRange(today.slice(0, 7)).to}/>
    <Field label="Alert percentage"><input name="alert_percent" defaultValue={budget?.alert_percent ?? 80} type="number" min={1} max={100} required/></Field>
    <label className="check-field"><input type="checkbox" role="switch" name="rollover" defaultChecked={budget?.rollover}/> Roll over unused budget</label>
  </>;
}

export function budgetFields(data: FormData) {
  return {
    limit: str(data, "amount"), start: str(data, "date"), end: str(data, "due"),
    rollover: data.has("rollover"), alert_percent: Number(str(data, "alert_percent")),
  };
}

function quickRequest(kind: QuickKind, data: FormData): [string, Record<string, unknown>] {
  const get = (field: string) => str(data, field);
  const optional = (field: string) => nullable(data, field);
  const date = get("date");
  const amount = get("amount");
  const account = get("account");
  switch (kind) {
    case "expense": case "income": return ["money/transactions/", { kind, account, date, amount, payee: get("name"),
      ...(kind === "expense" ? {category:get("category")} : {}) }];
    case "transfer": {
      const target = get("target");
      switch (get("target_type")) {
        case "account": return ["money/transactions/transfer/", { source: account, destination: target,
          amount, date, ...(get("fee") ? { fee: get("fee") } : {}) }];
        case "savings": case "project": return ["money/allocations/", { goal: target, account, amount,
          ...(get("destination") ? { destination: get("destination") } : {}) }];
        case "loan": return ["money/settlements/", { loan: target, account, amount, date }];
        case "bill": return ["money/settlements/", { occurrence: target, account, amount, date }];
        default: throw new Error("Choose where the money is going.");
      }
    }
    case "bill": return ["money/schedules/", { name: get("biller") || get("name"), kind: get("kind"), amount, starts_on: date,
      account: optional("account"), frequency: get("frequency"), category: optional("category"), biller_category: get("biller_category"),
      reminder_days: get("reminder_days") ? Number(get("reminder_days")) : null,
      review_days: get("review_days") ? Number(get("review_days")) : null,
      ends_on: optional("ends_on"), estimate: data.has("estimate") }];
    case "loan": return ["money/loans/", { direction: get("direction"), counterparty: get("name"), account,
      principal: amount, ...(get("outstanding") ? { opening_outstanding: get("outstanding") } : {}),
      starts_on: date, due: get("due"), new: data.has("new") }];
    case "task": return ["tasks/", { title: get("name"), due: optional("date"), project_id: optional("project"),
      parent: optional("parent"), priority: Number(get("priority")), frequency: get("frequency") }];
    case "project": return ["projects/", { title: get("name"), description: get("description"), deadline: optional("date") }];
    case "event": return ["events/", { title: get("name"), starts_at: new Date(get("start_time")).toISOString(),
      ends_at: new Date(get("end_time")).toISOString() }];
    case "account": return ["money/accounts/", { name: get("name"), type: get("type"), opening_balance: amount,
      opening_date: date, provider: optional("provider"), custom_provider: get("provider") ? "" : get("custom_provider"),
      ...(get("subtype") ? { subtype: get("subtype") } : {}) }];
    case "category": return ["money/categories/", { name: get("name"), parent: optional("parent") }];
    case "budget": return ["money/budgets/", { category: get("category"), ...budgetFields(data) }];
    case "goal": return ["money/goals/", { name: get("name"), emoji: get("emoji"), kind: get("kind"), target: amount, due: optional("date") }];
    case "savings-project": return ["money/goals/", { name: get("name"), emoji: get("emoji"), kind: "project", due: optional("date") }];
    default: throw new Error("Unknown entry type.");
  }
}

type EntryKind = "income" | "expense" | "transfer";
type QuickProps = {
  kind: QuickKind; today: string; project?: string; onClose: () => void; onSaved?: () => void;
};
const transferTypes = [
  {value:"account", label:"Account"}, {value:"savings", label:"Goal"},
  {value:"project", label:"Project"}, {value:"loan", label:"Loan"}, {value:"bill", label:"Bill"},
];

function EntryFeedback({ kind, amount, label, saved, onClose }: {
  kind: EntryKind; amount: string; label: string; saved: boolean; onClose: () => void;
}) {
  const close = useRef(onClose);
  useEffect(() => { close.current = onClose; });
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => close.current(), 1850);
    return () => clearTimeout(timer);
  }, [saved]);
  if (!saved) return <div className="entry-feedback"><Skeleton shape="balance" label="Saving"/></div>;
  return <button type="button" className="entry-feedback" data-kind={kind} data-saved="true"
    onClick={onClose} aria-label="Dismiss confirmation">
    <span className="save-indicator" aria-hidden="true">
      <svg viewBox="0 0 64 64">
        <circle cx="32" cy="32" r="28" pathLength="100"/>
        <path d="M19 33l9 9 18-20" pathLength="100"/>
      </svg>
      {kind === "income" && Array.from({length:16}, (_, index) =>
        <i key={index} style={{transform:"rotate(" + (index * 22.5) + "deg)"}}/>)}
    </span>
    <span role="status">{label}</span>
    <strong>{amount}</strong>
  </button>;
}

function EntrySheet({kind, today, onClose}: {kind: EntryKind; today: string; onClose: () => void}) {
  const profile = useProfile();
  const { accounts, account: home, select, loading } = useHomeAccount();
  const categories = useCategories(kind === "expense");
  const [amount, setAmount] = useState("");
  const [source, setSource] = useState("");
  const [transferType, setTransferType] = useState("account");
  const { glass } = useFeedback();
  const [phase, setPhase] = useState<"editing" | "saving" | "saved">("editing");
  const refresh = useRefresh(kind === "transfer" ? "settlement" : "entry");
  const transfer = kind === "transfer";
  const toGoal = transfer && (transferType === "savings" || transferType === "project");
  const goals = useCollection<Goal>(toGoal ? url("money/goals/", {kind:transferType === "project" ? "project" : "standard"}) : null);
  const loans = useCollection<Loan>(transfer && transferType === "loan" ? API + "money/loans/" : null);
  const bills = useCollection<Occurrence>(transfer && transferType === "bill" ?
    url("money/occurrences/", {from:today, to:shiftDay(today,35), arrears:"true"}) : null);
  const active = accounts.data?.results.filter(account => !account.closed_on) ?? [];
  const from = active.find(account => account.id === source) ?? home;
  const choices = accountChoices(active);
  const others = choices.filter(choice => choice.value !== from?.id);
  const money = (value: string) => cash(value, profile?.currency, profile?.privacy_mode);
  const targets = transferType === "account" ? others : toGoal ?
    (goals.data?.results ?? []).map(goal => ({value:goal.id, label:goal.name, icon:goal.emoji ? <GoalEmoji emoji={goal.emoji}/> : undefined})) :
    transferType === "loan" ? (loans.data?.results ?? []).filter(loan => loan.direction === "i_owe" && Number(loan.remaining) > 0)
      .map(loan => ({value:loan.id, label:loan.counterparty + " · " + money(loan.remaining)})) :
    (bills.data?.results ?? []).filter(bill => bill.kind !== "income" && bill.status === "open" && Number(bill.remaining) > 0)
      .map(bill => ({value:bill.id, icon:<MoneyIcon name={bill.name} kind={bill.kind}/>, label:bill.name + " · " + bill.due + " · " + money(bill.remaining)}));
  const empty = !loading && accounts.data && !from;
  const result = toGoal ? "Savings recorded" : ["loan","bill"].includes(transferType) ? "Payment recorded" :
    transfer ? "Transfer recorded" : human(kind) + " saved";
  return <Modal title={labels[kind]} onClose={onClose} feedback={!glass && phase !== "editing" &&
    <EntryFeedback kind={kind} amount={money(amount)} label={result} saved={phase === "saved"} onClose={onClose}/>}>
    <ErrorNote error={accounts.error ?? categories.error ?? goals.error ?? loans.error ?? bills.error}/>
    {empty ? <Empty text="Add an account in Settings first."/> :
      <Form className="entry-form" confirmation={result} disabled={!from || !(Number(amount) > 0) || (transfer && !targets.length)}
        run={async (data,key) => {
          const [path, payload] = quickRequest(kind, data);
          if (!glass) setPhase("saving");
          try {
            await write(API + path, payload, {key});
            select(str(data, "account"));
            refresh();
          } catch (error) {
            setPhase("editing");
            throw error;
          }
        }} onSuccess={() => setPhase("saved")}>
        <input type="hidden" name="amount" value={amount}/>
        <Numpad value={amount} onChange={setAmount} currency={profile?.currency ?? "ZMW"}
          note={from && <>Balance <strong>{money(from.balance)}</strong></>}>
          {transfer && <Field label="Transfer to" wide>
            <Select name="target_type" capsules options={transferTypes} value={transferType} onChange={setTransferType}/>
          </Field>}
          <Field label={transfer ? "From" : "Account"}>
            <Select name="account" options={choices} required value={from?.id ?? ""} onChange={setSource}/>
          </Field>
          {transfer && <Field label="To">
            <Select key={transferType + ":" + from?.id} name="target" required options={targets}
              placeholder={targets.length ? "Choose destination" : "None available"}/>
          </Field>}
          {transfer && transferType === "account" && <Amount name="fee" label="Fee (optional)" required={false}/>}
          {toGoal && <Field label="Move to account (optional)" wide>
            <Select key={from?.id} name="destination" options={others} placeholder="Keep in source account"/>
          </Field>}
          {!toGoal && <DateField defaultValue={today} wide={transfer && transferType !== "account"}/>}
          {!transfer && <Field label={kind === "income" ? "Income source" : "Paid to (optional)"} wide={kind === "income"}>
            <input name="name" placeholder={kind === "income" ? "Salary, freelance work…" : "Shop or person"}
              maxLength={120} required={kind === "income"}/>
          </Field>}
          {kind === "expense" && <Field label="Category">
            <Select name="category" options={categoryChoices(categories.data?.results)} placeholder="Choose category" required/>
          </Field>}
        </Numpad>
      </Form>}
  </Modal>;
}

export function QuickForm(props: QuickProps) {
  const {kind, today, onClose} = props;
  if (kind === "income" || kind === "expense" || kind === "transfer") {
    return <EntrySheet kind={kind} today={today} onClose={onClose}/>;
  }
  return <SetupSheet {...props} kind={kind}/>;
}

function SetupSheet({kind, today, project, onClose, onSaved}: QuickProps & {kind: Exclude<QuickKind, EntryKind>}) {
  const [accountType, setAccountType] = useState("bank");
  const [provider, setProvider] = useState("");
  const [biller, setBiller] = useState("");
  const [selectedBiller, setSelectedBiller] = useState("");
  const [planKind, setPlanKind] = useState("bill");
  const [isNewLoan, setIsNewLoan] = useState(false);
  const [taskProject, setTaskProject] = useState(project ?? "");
  const [providerName, setProviderName] = useState("");
  const refresh = useRefresh();
  const hasAccount = kind === "bill" || kind === "loan";
  const hasCategory = kind === "category" || kind === "budget" || (kind === "bill" && planKind !== "income");
  const accounts = useAccounts(hasAccount);
  const categories = useCategories(hasCategory);
  const projects = useCollection<Project>(kind === "task" ? API + "projects/" : null);
  const tasks = useCollection<Task>(kind === "task" ? API + "tasks/" : null);
  const providers = useCollection<Provider, { custom: {type: string; name: string}[] }>(kind === "account" && accountType !== "cash" ?
    url("money/providers/", { type: accountType }) : null);
  const presets = useApi<{billers: Record<string, string[]>; recent: string[]}>(kind === "bill" ? url("money/presets/") : null);
  const billers: Record<string, string[]> = {
    ...presets.data?.billers,
    digital_services: ["ChatGPT", "iCloud+", "Google One", "Dropbox", "OneDrive", "YouTube Premium", "Disney+"],
  };
  const names = [...new Set([...(biller ? billers[biller] ?? [] : Object.values(billers).flat()), ...(presets.data?.recent ?? [])])]
    .sort((a,b)=>a.localeCompare(b));
  const accountsList = accountChoices(accounts.data?.results);
  const categoriesList = categoryChoices(categories.data?.results);
  const named = kind !== "budget" && kind !== "bill";
  const title = kind === "account" ? "Account name" : kind === "loan" ? "Person or institution" :
    ["task", "event", "project"].includes(kind) ? "Title" : "Name";
  const dueDate = ["project", "task", "goal", "savings-project"].includes(kind);
  return <Modal title={labels[kind]} onClose={onClose}>
    <ErrorNote error={accounts.error ?? categories.error ?? providers.error ?? presets.error ?? projects.error ?? tasks.error}/>
    <Form className="setup-form" confirmation={human(kind.replace("-", " ")) + " saved"}
      receipt={kind === "task" && project ? { detail:["Project",projects.data?.results.find(row=>row.id===project)?.title ?? "This project"] } : undefined}
      run={async (data,key) => {
      const [path, payload] = quickRequest(kind, data);
      await write(API + path, payload, {key});
      refresh();
    }} onSuccess={onSaved ?? onClose}>
      {named && <Field label={title} wide><input name="name"
        placeholder={kind === "account" ? "e.g. Everyday Bank" : undefined} maxLength={kind === "project" || kind === "task" ? 160 : 120} required /></Field>}
      {(kind === "goal" || kind === "savings-project") && <GoalEmojiPicker />}
      {kind === "bill" && <>
        <Field label="Item type" wide><Select name="kind" options={opts(["bill", "rent", "subscription", "income"])} value={planKind}
          onChange={(value)=>{setPlanKind(value);setBiller("");setSelectedBiller("");}} /></Field>
        {planKind !== "income" && <>
          <Field label="Biller category"><Select name="biller_category" options={opts(Object.keys(billers))} value={biller}
            onChange={(value)=>{setBiller(value);setSelectedBiller("");}} placeholder="All billers" /></Field>
          <Field label="Biller"><Select name="biller" options={names.map(value=>({value,label:value,icon:<MoneyIcon name={value} category={biller} kind={planKind}/>}))} value={selectedBiller}
            placeholder="Custom biller" onChange={setSelectedBiller}/></Field>
        </>}
        {!selectedBiller && <Field label={planKind === "income" ? "Income source" : "Biller name"} wide><input name="name" maxLength={120} required/></Field>}
      </>}
      {kind === "account" && <>
        <Field label="Account type" wide><Select name="type" options={opts(ACCOUNT_TYPES)} value={accountType}
          onChange={(value) => { setAccountType(value); setProvider(""); setProviderName(""); }} /></Field>
        {accountType === "bank" && <Field label="Subtype (optional)" wide><Select name="subtype" options={opts(["current", "savings", "other"])} placeholder="None" /></Field>}
        {accountType !== "cash" && <>
          {accountType !== "other" && <Field label="Provider" wide><Select name="provider"
            options={(providers.data?.results ?? []).map(row=>({value:row.id,label:row.name,icon:<ProviderLogo providerKey={row.key}/>}))}
            value={provider} onChange={setProvider} placeholder="Other or no provider" /></Field>}
          {!provider && <><Field label="Custom provider (optional)" wide><input name="custom_provider" maxLength={120} value={providerName} onChange={event=>setProviderName(event.target.value)} /></Field>
            {Boolean(providers.data?.custom?.length) && <Field label="Saved providers" wide><Select placeholder="Choose a saved provider" value={providerName} onChange={setProviderName}
              options={(providers.data?.custom??[]).map(item=>({value:item.name,label:item.name}))}/></Field>}</>}</>}
      </>}
      {kind === "loan" && <Field label="Direction" wide><Select name="direction"
        options={[{value:"i_owe",label:"I owe money"},{value:"owed_to_me",label:"Owed to me"}]}/></Field>}
      {hasAccount && <AccountField accounts={accountsList} label={kind === "bill" ? "Funding account (optional)" : "Account"} required={kind === "loan"}/>}
      {hasCategory && kind !== "category" && <Field label="Category">
        <Select name="category" options={categoriesList} placeholder="Choose category" required/>
      </Field>}
      {kind === "category" && <Field label="Parent category" wide><Select name="parent" options={categoryChoices(categories.data?.results.filter(row=>!row.parent))}
        placeholder="Top-level category" /></Field>}
      {["loan", "bill", "account", "budget", "goal"].includes(kind) &&
        <Amount label={kind === "account" ? "Opening balance" : kind === "loan" ? "Principal" : kind === "goal" ? "Target" : kind === "budget" ? "Limit" : "Amount"}
          defaultValue={kind === "account" ? "0.00" : undefined} signed={kind === "account"}/>}
      {!["event", "category"].includes(kind) && <DateField
        label={kind === "account" ? "Opening date" : dueDate ? "Due date (optional)" : "Start date"}
        defaultValue={kind === "budget" ? today.slice(0,8)+"01" : dueDate ? undefined : today} required={!dueDate}/>}
      {kind === "budget" && <BudgetOptions today={today}/>}
      {kind === "bill" && <><Field label="Repeat"><Select name="frequency" options={opts(FREQUENCIES)} defaultValue="monthly" /></Field>
        <details className="form-options wide-field"><summary>Reminders & end date</summary><div className="form-grid">
        <DateField name="ends_on" label="Last date (optional)" required={false} />
        <Field label="Reminder days before"><input name="reminder_days" type="number" min={0} max={90} placeholder="Off" /></Field>
        {planKind === "subscription" && <Field label="Review days before"><input name="review_days" type="number" min={0} max={90} placeholder="Off" /></Field>}
        </div></details>
        <label className="check-field"><input type="checkbox" role="switch" name="estimate" /> Amount is an estimate</label></>}
      {kind === "loan" && <>
        <DateField name="due" label="Repayment due" defaultValue={today} />
        {!isNewLoan && <Amount name="outstanding" label="Still owed (optional)" required={false} />}
        <label className="check-field"><input type="checkbox" role="switch" name="new" checked={isNewLoan} onChange={(e) => setIsNewLoan(e.target.checked)} /> Post the new loan to this account</label></>}
      {kind === "goal" && <Field label="Purpose"><Select name="kind" options={[{value:"savings",label:"Savings goal"},{value:"expense",label:"Irregular expense"}]} /></Field>}
      {kind === "task" && <><Field label="Project">{project ?
        <><input type="hidden" name="project" value={project} /><span className="muted">{projects.data?.results.find((item) => item.id === project)?.title ?? "This project"}</span></> :
        <Select name="project" placeholder="Inbox" value={taskProject} onChange={setTaskProject} options={(projects.data?.results ?? []).filter((p) => p.status !== "archived").map((p) => ({value:p.id,label:p.title}))} />}</Field>
        <Field label="Priority"><Select name="priority" options={["None", "Low", "Normal", "High"].map((label,i)=>({value:String(i),label}))} defaultValue="2" /></Field>
        <Field label="Repeat"><Select name="frequency" options={opts(FREQUENCIES)} /></Field>
        <Field label="Parent task"><Select key={taskProject} name="parent" placeholder="No parent" options={(tasks.data?.results ?? []).filter((task) => !task.parent && (task.project_id ?? "") === taskProject).map((t) => ({value:t.id,label:t.title}))} /></Field>
      </>}
      {kind === "event" && <><Field label="Starts at"><input name="start_time" type="datetime-local" defaultValue={today + "T09:00"} required /></Field><Field label="Ends at"><input name="end_time" type="datetime-local" defaultValue={today + "T10:00"} required /></Field></>}
      {kind === "project" && <Field label="Description (optional)" wide><textarea name="description" rows={2} maxLength={4000} /></Field>}
    </Form>
  </Modal>;
}

export function useRecordSettlement() {
  const refresh = useRefresh("settlement");
  const { glass, notify } = useFeedback();
  async function record(item: Commitment, details: Record<string, string>, key: string) {
    await write(API + "money/settlements/", { [item.type]: item.id, ...details }, { key });
    if (!glass) notify(item.label + (Number(item.amount) > 0 ? " · Receipt recorded" : " · Payment recorded"));
    // Some embedded browsers expose vibration but deny it at runtime.
    try { navigator.vibrate?.([28, 45, 18]); } catch { /* The payment is already posted. */ }
  }
  return { record, refresh };
}

export function SettlementForm({ item, today, onClose, onDetails }: {
  item: Commitment; today: string; onClose: () => void; onDetails?: () => void;
}) {
  const accounts = useAccounts();
  const profile = useProfile();
  const field = item.type === "loan" ? "loan" : "occurrence";
  const id = item.id;
  const [link, setLink] = useState(false);
  const options = useCollection<Entry>(link ? url("money/payment-matches/", { [field]: id, date: today }) : null);
  const { record, refresh } = useRecordSettlement();
  const amount = Math.abs(Number(item.amount)).toFixed(2);
  const incoming = Number(item.amount) > 0;
  return <Modal title={(incoming ? "Record receipt · " : "Record payment · ") + item.label} onClose={onClose}>
    <div className="settlement-summary"><MoneyIcon name={item.label} kind={item.type}/>
      <span>{cash(amount, profile?.currency, profile?.privacy_mode)} remaining</span>
    </div>
    <ErrorNote error={accounts.error ?? options.error} />
    <label className="check-field match-toggle"><input type="checkbox" role="switch" checked={link} onChange={(event) => setLink(event.target.checked)} /> Link an existing transaction</label>
    <Form confirmation={link ? "Transaction linked" : incoming ? "Receipt recorded" : "Payment recorded"}
      receipt={{ detail: [item.type === "loan" ? "Loan" : incoming ? "Source" : "Bill", item.label],
        link: link ? { entries: options.data?.results, accounts: accounts.data?.results } : undefined }}
      run={async (data, key) => {
        await record(item, link ? { entry: str(data, "entry") } :
          { account: str(data, "account"), amount: str(data, "amount"), date: str(data, "date") }, key);
        refresh();
      }} onSuccess={onClose} submit={link ? "Link transaction" : incoming ? "Record receipt" : "Record payment"}>
      {link ? <Field label="Eligible transaction" wide><Select required name="entry" placeholder="Choose transaction" options={(options.data?.results ?? []).map((e) => ({ value: e.id, label: e.date + " · " + (e.payee || human(e.kind)) + " · " + cash(e.amount,profile?.currency,profile?.privacy_mode), icon: <MoneyIcon name={e.payee} kind={e.kind}/> }))} /></Field> :
        <><AccountField accounts={accountChoices(accounts.data?.results)} value={item.account_id ?? undefined} /><Amount defaultValue={amount} /><DateField defaultValue={today} /></>}
    </Form>
    {onDetails && <button className="button full-action" onClick={onDetails}>
      {field === "loan" ? "Loan details & history" : "Edit scheduled payment"}
    </button>}
  </Modal>;
}
