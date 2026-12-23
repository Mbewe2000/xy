"use client";

import { useState } from "react";
import { API, type Page, url, useApi, useCollection, useRefresh, write } from "@/lib/api";
import { cash, human } from "@/lib/format";
import type { Account, Category, Commitment, Entry, Project, Provider, Task } from "@/lib/types";
import { ErrorNote, Field, Form, Modal, Select, nullable, str } from "./ui";

export type QuickKind = "expense" | "income" | "transfer" | "bill" | "loan" | "task" | "project" | "event" | "account" | "category" | "budget" | "goal" | "savings-project";

export const ACCOUNT_TYPES = ["bank", "mobile_money", "wallet", "cash", "deposit_institution", "other"];
export const FREQUENCIES = ["once", "daily", "weekly", "fortnightly", "monthly", "quarterly", "annually"];
const labels: Record<QuickKind, string> = {
  expense: "Add expense", income: "Add income", transfer: "Record transfer", bill: "Add recurring item",
  loan: "Add loan", task: "Add task", project: "Add project", event: "Add event", account: "Add account",
  category: "Add category", budget: "Create budget", goal: "Create goal", "savings-project": "New savings project",
};
export const opts = (values: string[]) => values.map((value) => ({ value, label: human(value) }));
export const accountChoices = (rows?: Account[]) => (rows ?? []).filter((row) => !row.closed_on).map((row) => ({ value: row.id, label: row.name }));
export function categoryChoices(rows: Category[] = []) {
  const names = new Map(rows.map(({id,name})=>[id,name]));
  return rows.map(row=>({value:row.id,label:row.parent && names.has(row.parent) ? names.get(row.parent)+" / "+row.name : row.name}))
    .sort((a,b)=>a.label.localeCompare(b.label));
}

export function useAccounts(enabled = true) { return useCollection<Account>(enabled ? API + "money/accounts/" : null); }
export function useCategories(enabled = true) { return useCollection<Category>(enabled ? API + "money/categories/" : null); }

export function AccountField({ accounts, label = "Account", name = "account", value, required = true }: {
  accounts: {value: string; label: string}[]; label?: string; name?: string; value?: string; required?: boolean;
}) {
  return <Field label={label}><Select name={name} options={accounts} placeholder="Choose account" required={required}
    defaultValue={value} autoSelectSingle={value===undefined} /></Field>;
}
export function Amount({ name = "amount", label = "Amount", defaultValue, required = true, signed = false }: {
  name?: string; label?: string; defaultValue?: string; required?: boolean; signed?: boolean;
}) { return <Field label={label}><input name={name} type="number" step=".01" min={signed ? undefined : 0} placeholder="0.00" defaultValue={defaultValue} required={required} /></Field>; }
export function DateField({ name = "date", label = "Date", defaultValue, required = true }: {
  name?: string; label?: string; defaultValue?: string; required?: boolean;
}) { return <Field label={label}><input name={name} type="date" defaultValue={defaultValue} required={required} /></Field>; }

function quickRequest(kind: QuickKind, data: FormData, day: string): [string, Record<string, unknown>] {
  const get = (field: string) => str(data, field);
  const optional = (field: string) => nullable(data, field);
  const date = get("date");
  const amount = get("amount");
  const account = get("account");
  switch (kind) {
    case "expense": case "income": return ["money/transactions/", { kind, account, date, amount, payee: get("name"),
      ...(get("category") ? { category: get("category") } : {}) }];
    case "transfer": return ["money/transactions/transfer/", { source: account, destination: get("destination"),
      amount, date, ...(get("fee") ? { fee: get("fee") } : {}) }];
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
    case "budget": return ["money/budgets/", { category: get("category"), limit: amount, start: date, end: get("due"),
      rollover: data.has("rollover"), alert_percent: Number(get("alert_percent") || 80) }];
    case "goal": return ["money/goals/", { name: get("name"), kind: get("kind"), target: amount, due: optional("date") }];
    case "savings-project": return ["money/goals/", { name: get("name"), kind: "project", due: optional("date") }];
    default: throw new Error("Unknown entry type for " + day);
  }
}

export function QuickForm({ kind, today, project, onClose, onSaved }: {
  kind: QuickKind; today: string; project?: string; onClose: () => void; onSaved?: () => void;
}) {
  const [accountType, setAccountType] = useState("bank");
  const [provider, setProvider] = useState("");
  const [biller, setBiller] = useState("");
  const [selectedBiller, setSelectedBiller] = useState("");
  const [planKind, setPlanKind] = useState("bill");
  const [isNewLoan, setIsNewLoan] = useState(false);
  const [providerName, setProviderName] = useState("");
  const refresh = useRefresh();
  const hasAccount = ["expense", "income", "transfer", "bill", "loan"].includes(kind);
  const hasCategory = ["expense", "income", "bill", "budget", "category"].includes(kind);
  const accounts = useAccounts(hasAccount);
  const categories = useCategories(hasCategory);
  const projects = useApi<Page<Project>>(kind === "task" ? API + "projects/" : null);
  const tasks = useApi<Page<Task>>(kind === "task" ? API + "tasks/" : null);
  const providers = useCollection<Provider, { custom: {type: string; name: string}[] }>(kind === "account" && accountType !== "cash" ?
    url("money/providers/", { type: accountType }) : null);
  const presets = useApi<{billers: Record<string, string[]>; recent: string[]}>(kind === "bill" ? url("money/presets/") : null);
  const billers = presets.data?.billers ?? {};
  const names = [...new Set([...(biller ? billers[biller] ?? [] : Object.values(billers).flat()), ...(presets.data?.recent ?? [])])]
    .sort((a,b)=>a.localeCompare(b));
  const accountsList = accountChoices(accounts.data?.results);
  const categoriesList = categoryChoices(categories.data?.results);
  const named = !["transfer", "budget", "bill"].includes(kind);
  const title = kind === "account" ? "Account name" : kind === "loan" ? "Person or institution" :
    kind === "task" || kind === "event" || kind === "project" ? "Title" : kind === "income" ? "Income source" : kind === "expense" ? "Payee" : "Name";
  return <Modal title={labels[kind]} onClose={onClose}>
    <ErrorNote error={accounts.error ?? categories.error ?? providers.error ?? presets.error} />
    <Form run={async (data, key) => {
      const [path, payload] = quickRequest(kind, data, today);
      await write(API + path, payload, { key });
      await refresh();
    }} onSuccess={onSaved ?? onClose} submit={kind === "transfer" ? "Record transfer" : "Save"}>
      {named && <Field label={title} wide><input name="name"
        placeholder={kind === "account" ? "e.g. Everyday Bank" : undefined} maxLength={kind === "project" || kind === "task" ? 160 : 120} required /></Field>}
      {kind === "bill" && <>
        <Field label="Item type"><Select name="kind" options={opts(["bill", "rent", "subscription", "income"])} value={planKind}
          onChange={(value)=>{setPlanKind(value);setBiller("");setSelectedBiller("");}} /></Field>
        {planKind !== "income" && <>
          <Field label="Biller category"><Select name="biller_category" options={opts(Object.keys(billers))} value={biller}
            onChange={(value)=>{setBiller(value);setSelectedBiller("");}} placeholder="All billers" /></Field>
          <Field label="Biller" wide><Select name="biller" options={names.map(value=>({value,label:value}))} value={selectedBiller}
            placeholder="Custom biller" onChange={setSelectedBiller}/></Field>
        </>}
        {!selectedBiller && <Field label={planKind === "income" ? "Income source" : "Biller name"} wide><input name="name" maxLength={120} required/></Field>}
      </>}
      {kind === "account" && <>
        <Field label="Account type"><Select name="type" options={opts(ACCOUNT_TYPES)} value={accountType}
          onChange={(value) => { setAccountType(value); setProvider(""); setProviderName(""); }} /></Field>
        {accountType === "bank" && <Field label="Subtype"><Select name="subtype" options={opts(["current", "savings", "other"])} placeholder="Choose subtype" /></Field>}
        {accountType !== "cash" && <>
          <Field label="Provider" wide><Select name="provider" options={(providers.data?.results ?? []).map((row) => ({value: row.id, label: row.name}))}
            value={provider} onChange={setProvider} placeholder="Other or no provider" /></Field>
          {!provider && <><Field label="Custom provider"><input name="custom_provider" maxLength={120} value={providerName} onChange={event=>setProviderName(event.target.value)} /></Field>
            {Boolean(providers.data?.custom?.length) && <Field label="Saved providers" wide><Select placeholder="Choose a saved provider" value={providerName} onChange={setProviderName}
              options={(providers.data?.custom??[]).map(item=>({value:item.name,label:item.name}))}/></Field>}</>}</>}
      </>}
      {hasAccount && <AccountField accounts={accountsList} label={kind === "transfer" ? "From" : kind === "bill" ? "Funding account" : "Account"} required={kind !== "bill"} />}
      {kind === "transfer" && <><AccountField accounts={accountsList} label="To" name="destination" /><Amount name="fee" label="Fee (optional)" required={false} /></>}
      {hasCategory && kind !== "category" && <Field label="Category"><Select name="category" options={categoriesList} placeholder="Choose category"
        required={kind === "expense" || kind === "budget" || (kind === "bill" && planKind !== "income")} /></Field>}
      {kind === "category" && <Field label="Parent category"><Select name="parent" options={categoryChoices(categories.data?.results.filter(row=>!row.parent))}
        placeholder="Top-level category" /></Field>}
      {["loan", "expense", "income", "transfer", "bill", "account", "budget", "goal"].includes(kind) &&
        <Amount label={kind === "account" ? "Opening balance" : kind === "loan" ? "Principal" : kind === "goal" ? "Target" : kind === "budget" ? "Limit" : "Amount"} defaultValue={kind === "account" ? "0.00" : undefined} signed={kind === "account"} />}
      {!["event", "category"].includes(kind) && <DateField label={kind === "loan" || kind === "bill" || kind === "budget" ? "Start date" : kind === "account" ? "Opening date" : ["project", "task", "goal", "savings-project"].includes(kind) ? "Due date" : "Date"}
        defaultValue={kind === "budget" ? today.slice(0, 8) + "01" : kind === "savings-project" ? undefined : today} required={!["project", "task", "goal", "savings-project"].includes(kind)} />}
      {kind === "budget" && <><DateField name="due" label="End date" /><Field label="Alert percentage"><input name="alert_percent" defaultValue="80" type="number" min={1} max={100} /></Field><label className="check-field"><input type="checkbox" name="rollover" /> Roll over unused budget</label></>}
      {kind === "bill" && <><Field label="Repeat"><Select name="frequency" options={opts(FREQUENCIES)} defaultValue="monthly" /></Field>
        <DateField name="ends_on" label="Last date (optional)" required={false} />
        <Field label="Reminder days before"><input name="reminder_days" type="number" min={0} max={90} placeholder="Off" /></Field>
        {planKind === "subscription" && <Field label="Review days before"><input name="review_days" type="number" min={0} max={90} placeholder="Off" /></Field>}
        <label className="check-field"><input type="checkbox" name="estimate" /> Amount is an estimate</label></>}
      {kind === "loan" && <><Field label="Direction"><Select name="direction" options={[{value:"i_owe",label:"I owe money"},{value:"owed_to_me",label:"Owed to me"}]} /></Field>
        <DateField name="due" label="Repayment due" defaultValue={today} />
        {!isNewLoan && <Amount name="outstanding" label="Opening amount owed (optional)" required={false} />}
        <label className="check-field"><input type="checkbox" name="new" checked={isNewLoan} onChange={(e) => setIsNewLoan(e.target.checked)} /> Record a new disbursement</label></>}
      {kind === "goal" && <Field label="Purpose"><Select name="kind" options={[{value:"savings",label:"Savings goal"},{value:"expense",label:"Irregular expense"}]} /></Field>}
      {kind === "task" && <><Field label="Project">{project ?
        <><input type="hidden" name="project" value={project} /><span className="muted">{projects.data?.results.find((item) => item.id === project)?.title ?? "This project"}</span></> :
        <Select name="project" placeholder="Inbox" options={(projects.data?.results ?? []).filter((p) => p.status !== "archived").map((p) => ({value:p.id,label:p.title}))} />}</Field>
        <Field label="Priority"><Select name="priority" options={["None", "Low", "Normal", "High"].map((label,i)=>({value:String(i),label}))} defaultValue="2" /></Field>
        <Field label="Repeat"><Select name="frequency" options={opts(FREQUENCIES)} /></Field>
        <Field label="Parent task"><Select name="parent" placeholder="No parent" options={(tasks.data?.results ?? []).filter((task) => !task.parent && (project ? task.project_id === project : !task.project_id)).map((t) => ({value:t.id,label:t.title}))} /></Field>
      </>}
      {kind === "event" && <><Field label="Starts at"><input name="start_time" type="datetime-local" defaultValue={today + "T09:00"} required /></Field><Field label="Ends at"><input name="end_time" type="datetime-local" defaultValue={today + "T10:00"} required /></Field></>}
      {kind === "project" && <Field label="Description (optional)" wide><textarea name="description" rows={2} maxLength={4000} /></Field>}
    </Form>
  </Modal>;
}

export function SettlementForm({ item, today, onClose }: { item: Commitment; today: string; onClose: () => void }) {
  const accounts = useAccounts();
  const field = item.type === "loan" ? "loan" : "occurrence";
  const id = item.id;
  const [link, setLink] = useState(false);
  const options = useCollection<Entry>(link ? url("money/payment-matches/", { [field]: id, date: today }) : null);
  const refresh = useRefresh();
  const amount = Math.abs(Number(item.amount)).toFixed(2);
  const incoming = Number(item.amount) > 0;
  return <Modal title={(incoming ? "Record receipt · " : "Record payment · ") + item.label} onClose={onClose}>
    <p className="muted form-intro">{cash(amount)} remaining</p>
    <ErrorNote error={accounts.error ?? options.error} />
    <label className="check-field match-toggle"><input type="checkbox" checked={link} onChange={(event) => setLink(event.target.checked)} /> Link an existing transaction</label>
    <Form run={async (data, key) => {
      const payload = link ? { [field]: id, entry: str(data, "entry") } :
        { [field]: id, account: str(data, "account"), amount: str(data, "amount"), date: str(data, "date") };
      await write(API + "money/settlements/", payload, { key }); await refresh();
    }} onSuccess={onClose} submit={link ? "Link transaction" : incoming ? "Record receipt" : "Record payment"}>
      {link ? <Field label="Eligible transaction" wide><Select required name="entry" placeholder="Choose transaction" options={(options.data?.results ?? []).map((e) => ({ value: e.id, label: e.date + " · " + (e.payee || human(e.kind)) + " · " + cash(e.amount) }))} /></Field> :
        <><AccountField accounts={accountChoices(accounts.data?.results)} value={item.account_id ?? undefined} /><Amount defaultValue={amount} /><DateField defaultValue={today} /></>}
    </Form>
  </Modal>;
}
