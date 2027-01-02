"use client";

import { ChevronLeft, ChevronRight, CreditCard, ListFilter, Loan as LoanIcon, Plus, Search, Wallet } from "./icons";
import { useState } from "react";
import { API, type Page, url, useApi, useRefresh, write } from "@/lib/api";
import { AppLink } from "./navigation";
import { navigate, useFocusedRecord, usePlaceParam } from "@/lib/navigation";
import { cash, human, monthRange, niceDay, shiftDay } from "@/lib/format";
import type { Account, Allocation, Budget, Entry, Forecast, Goal, Loan, Occurrence, Profile, Receipt, SafeToSpend, Schedule } from "@/lib/types";
import { AccountField, accountChoices, Amount, budgetFields, BudgetOptions, categoryChoices, DateField, FREQUENCIES, opts, type QuickKind, useAccounts, useCategories } from "./forms";
import { CreateButton, MenuRow, MonthPicker, ScreenHeader, SegmentedControl } from "./mobile";
import { SpendingBreakdown } from "./spending-breakdown";
import { useHomeAccount } from "./home-account";
import { PaymentRow, usePaymentSheet } from "./payment-row";
import { MoneyIcon } from "./money-icon";
import { GoalEmoji, GoalEmojiPicker } from "./goal-emoji";
import { ProviderLogo } from "./provider-logo";
import { providerLogos } from "@/lib/provider-logos";
import { Action, Card, ConfirmDelete, Empty, ErrorNote, Field, Form, Modal, nullable, Pager, Select, Skeleton, Status, str } from "./ui";

type Props = { profile: Profile; today: string; open: (kind: QuickKind) => void };
export const financeSections = [
  { key: "accounts", title: "Accounts", kind: "account", action: "Add account" },
  { key: "bills", title: "Bills & subscriptions", kind: "bill", action: "New bill" },
  { key: "loans", title: "Loans", kind: "loan", action: "New loan" },
  { key: "goals", title: "Savings goals", kind: "goal", action: "New goal" },
] as const;

const format = (profile: Profile, amount: number | string) => cash(amount, profile.currency, profile.privacy_mode);
const nameFor = (accounts: Account[], id: string | null) => accounts.find((account) => account.id === id)?.name ?? "Unassigned";

export function FinanceSettings({ section, detail, ...props }: Props & { section: typeof financeSections[number]; detail?: string }) {
  if (section.key === "loans" && detail === "history") return <div className="mobile-screen finance-screen">
    <ScreenHeader title="Loan history" back={["/settings/loans", "Loans"]}/>
    <Transactions {...props} loanHistory/>
  </div>;
  return <div className="mobile-screen finance-screen">
    <ScreenHeader title={section.title} back={["/settings", "Settings"]}>
      {section.key !== "goals" && <CreateButton label={section.action} onClick={() => props.open(section.kind)}/>}
    </ScreenHeader>
    {section.key === "accounts" && <Accounts {...props}/>}
    {section.key === "bills" && <Bills {...props}/>}
    {section.key === "loans" && <Loans {...props}/>}
    {section.key === "goals" && <Goals {...props}/>}
  </div>;
}

function Accounts({ profile, today, open }: Props) {
  const accounts = useAccounts();
  const accountId = usePlaceParam("account");
  const rows = accounts.data?.results ?? [];
  const selected = rows.find(row => row.id === accountId);
  if (accounts.isPending) return <Skeleton shape="list"/>;
  if (accounts.error) return <ErrorNote error={accounts.error}/>;
  if (selected) return <>
    <AppLink className="inline-link" href="/settings/accounts"><ChevronLeft size={15}/>All accounts</AppLink>
    <AccountDetails key={selected.id} selected={selected} profile={profile} today={today}
      onRemoved={() => navigate("/settings/accounts", true)}/>
  </>;

  return <>
    {[false, true].map(closed => {
      const group = rows.filter(account => Boolean(account.closed_on) === closed);
      if (!group.length) return null;
      return <section key={String(closed)}>
        <h2 className="group-title">{closed ? "Closed accounts" : "Active accounts"}</h2>
        <div className="menu-group" data-glass="panel">{group.map(account =>
          <MenuRow key={account.id} label={account.name} href={"/settings/accounts?account=" + account.id}
            detail={account.closed_on ? "Closed " + niceDay(account.closed_on, {day:"numeric", month:"short", year:"numeric"}) : human(account.type)}
            value={format(profile,account.balance)}
            icon={account.provider_key && Object.hasOwn(providerLogos, account.provider_key)
              ? <ProviderLogo providerKey={account.provider_key}/> : account.type === "cash" ? <Wallet/> : <CreditCard/>}/>
        )}</div>
      </section>;
    })}
    {!rows.length && <Card><Empty text="Add your first account to track its balance and payments."/>
      <button className="button primary full-action" onClick={()=>open("account")}><Plus size={17}/>Add account</button></Card>}
  </>;
}

function AccountDetails({ selected, profile, today, onRemoved }: Pick<Props, "profile" | "today"> & { selected: Account; onRemoved: () => void }) {
  const { account: home, select } = useHomeAccount();
  const [reconcile, setReconcile] = useState(false);
  const [close, setClose] = useState(false);
  const [rename, setRename] = useState(false);
  const refresh = useRefresh();
  const route = "money/accounts/" + selected.id + "/";
  const spend = useApi<SafeToSpend>(!selected.closed_on ? url("money/safe-to-spend/", { account_id: selected.id }) : null);
  const forecast = useApi<Forecast>(!selected.closed_on ? API + route + "forecast/" : null);
  return <>
    <div className="detail-grid money-details"><Card title={selected.name} aside={<Status label={selected.closed_on ? "Closed" : "Active"} tone={selected.closed_on ? "muted" : "green"} />}>
      <div className="detail-line"><span>Opened</span><span>{niceDay(selected.opening_date, {day:"numeric",month:"short",year:"numeric"})}</span></div>
      {selected.closed_on && <div className="detail-line"><span>Final balance</span><strong>{format(profile, selected.balance)}</strong></div>}
      <ErrorNote error={spend.error} />
      {spend.data && (selected.subtype === "savings" ? <>
        <div className="detail-line"><span>Balance</span><strong>{format(profile, spend.data.balance)}</strong></div>
        <p className="spend-note">Savings accounts are excluded from daily spending.</p>
      </> : <>
        <h3 className="spend-heading">Safe to spend today</h3>
        <SpendingBreakdown safe={spend.data} account={selected} profile={profile}/>
      </>)}
      {!selected.closed_on && (selected.id === home?.id
        ? <p className="spend-note">Shown on Home</p>
        : <button type="button" className="button" onClick={() => select(selected.id)}>Show on Home</button>)}
      <MenuRow label="Account history" href={"/reports/transactions?account=" + selected.id}/>
      <div className="toolbar account-actions"><button className="button secondary" onClick={() => setRename(true)}>Rename</button>
        {!selected.closed_on && <><button className="button secondary" onClick={() => setReconcile(true)}>Reconcile</button><button className="button secondary" onClick={() => setClose(true)}>Close account</button></>}
        <RemoveRecord key={selected.id} path={route} label="Delete account" description="An account with financial history will be closed and hidden from active accounts." onRemoved={onRemoved}/></div>
    </Card>{!selected.closed_on && <Card title="Balance forecast"><ErrorNote error={forecast.error}/>
      {forecast.data?.next_payday && <div className="detail-line"><div><strong>Next payday</strong><small>{forecast.data.next_payday.label} · {niceDay(forecast.data.next_payday.due)}</small></div><strong className="positive">{format(profile, forecast.data.next_payday.amount)}</strong></div>}
      {forecast.data?.first_shortfall && <p className="notice error">Projected shortfall on {niceDay(forecast.data.first_shortfall)}.</p>}
      {forecast.data?.timeline.length ? forecast.data.timeline.slice(0, 8).map((row) => <div className="detail-line" key={row.date}><span>{niceDay(row.date)}</span><strong>{format(profile, row.projected)}</strong></div>)
        : <Empty text="No scheduled cash movements in this range." />}
    </Card>}</div>
    {reconcile && selected && <Reconcile account={selected} today={today} profile={profile} onClose={() => setReconcile(false)} />}
    {rename && selected && <Modal title="Rename account" onClose={() => setRename(false)}><Form confirmation="Account renamed" run={async (data) => {
      await write(API + route, { name: str(data,"name") }, { method:"PATCH" }); await refresh();
    }} onSuccess={() => setRename(false)}><Field label="Name" wide><input name="name" defaultValue={selected.name} required /></Field></Form></Modal>}
    {close && selected && <Modal title={"Close " + selected.name + "?"} onClose={() => setClose(false)}>
      <p className="form-intro muted">Resolve its balance, savings, and commitments before closing it. Past transactions stay in your records.</p>
      <Action className="button danger" run={async () => { await write(API + route + "close/"); await refresh(); setClose(false); }}>Close account</Action>
    </Modal>}
  </>;
}

function Reconcile({ account, today, profile, onClose }: { account: Account; today: string; profile: Profile; onClose: () => void }) {
  const [preview, setPreview] = useState<{ date: string; actual: string; expected: string; difference: string }>();
  const refresh = useRefresh();
  return <Modal title={"Reconcile " + account.name} onClose={onClose}>
    {!preview ? <Form submit="Preview adjustment" run={async (data) => {
      const response = await fetch(url("money/accounts/" + account.id + "/reconciliation-preview/", {date: str(data,"date"), actual: str(data,"actual")}));
      const result = await response.json();
      if (!response.ok) throw new Error(result.detail ?? "Check the date and statement balance.");
      setPreview(result);
    }}><DateField defaultValue={today} /><Amount name="actual" label="Statement balance" signed /></Form> :
    <><div className="detail-line"><span>Tracked balance</span><strong>{format(profile, preview.expected)}</strong></div>
      <div className="detail-line"><span>Adjustment</span><strong>{format(profile, preview.difference)}</strong></div>
      <Form confirmation="Adjustment posted" receipt={{account:account.name, amount:preview.difference}} submit="Post adjustment" run={async (data,key) => {
        await write(API + "money/accounts/" + account.id + "/reconcile/", {date:preview.date, actual:preview.actual, expected:preview.expected, reason:str(data,"reason")}, {key});
        await refresh();
      }} onSuccess={onClose}><Field label="Reason" wide><input name="reason" required /></Field></Form>
      <button className="text-button" onClick={() => setPreview(undefined)}>Edit preview</button></>}
  </Modal>;
}

function transactionTone(entry: Entry) {
  if (entry.voided_at || !Number(entry.amount)) return "neutral";
  return Number(entry.amount) < 0 ? "debit" : "credit";
}

export function Transactions({ profile, today, open, preview = false, loanHistory = false, initialMonth = "" }: Props & {
  preview?: boolean; loanHistory?: boolean; initialMonth?: string;
}) {
  const initialAccount = usePlaceParam("account") ?? "";
  const initialKind = usePlaceParam("kind") ?? "";
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState(initialKind);
  const [category, setCategory] = useState("");
  const [account, setAccount] = useState(initialAccount);
  const [status, setStatus] = useState("");
  const [selectedMonth, setMonth] = useState(initialMonth);
  const month = preview ? initialMonth : selectedMonth;
  const historyLink = "/reports/transactions" + (month ? "?month=" + month : "");
  const [page, setPage] = useState(1);
  const { selected, select: setSelected } = useFocusedRecord();
  const period = month ? monthRange(month) : preview ? { from: today.slice(0,8) + "01", to: today } : {};
  const path = url("money/transactions/", { page: String(page), q: query, account, kind: loanHistory ? "loan" : kind, status: loanHistory ? "all" : status, category_group: category, ...period });
  const list = useApi<Page<Entry>>(path);
  const accounts = useAccounts();
  const categories = useCategories();
  const choices = categoryChoices(categories.data?.results);
  const labels = new Map(choices.map(choice=>[choice.value,choice.label]));
  const entries = list.data?.results ?? [];
  const accountNames = new Map(accounts.data?.results.map(row => [row.id, row.name]));
  const [filtering, setFiltering] = useState(Boolean(initialAccount || initialKind || initialMonth));
  const filtered = Boolean(account || kind || category || status || month);
  function clearFilters() {
    setMonth(""); setKind(""); setAccount(""); setCategory(""); setStatus(""); setQuery(""); setPage(1);
    if (initialAccount || initialKind || initialMonth) navigate("/reports/transactions", true);
  }
  return <Card className="history-list" title={loanHistory ? undefined : preview ? "Latest transactions" : "Transaction history"}
    aside={preview && <AppLink className="inline-link" href={historyLink}>View all <ChevronRight size={15}/></AppLink>}>
    {!preview && !loanHistory && <div className={"toolbar filters entry-filters" + (filtering ? " open" : "")}><button type="button" className="icon-btn filter-toggle" aria-label="Filters" aria-expanded={filtering} data-filtered={filtered} onClick={() => setFiltering(!filtering)}><ListFilter size={18} /></button><label className="filter-search"><Search size={17} /><input aria-label="Search transactions" placeholder="Search name or category" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} /></label>
      <Select placeholder="All accounts" value={account} onChange={(value)=>{setAccount(value);setPage(1);}}
        options={(accounts.data?.results ?? []).map(row=>({value:row.id,label:row.name + (row.closed_on ? " · Closed" : ""),
          icon:row.provider_key ? <ProviderLogo providerKey={row.provider_key}/> : undefined}))} />
      <Select placeholder="All types" value={kind} onChange={(value)=>{setKind(value);setPage(1);}}
        options={[{value:"expense",label:"Expenses"},{value:"income",label:"Income"},...opts(["refund","transfer","loan","fee","adjustment"])]} />
      <Select placeholder="All categories" value={category} onChange={(value)=>{setCategory(value);setPage(1);}}
        options={[...choices,{value:"uncategorized",label:"Uncategorized"}]}/>
      <Select placeholder="Posted" value={status} onChange={(value)=>{setStatus(value);setPage(1);}} options={opts(["all","voided"])} />
      {filtering && <div className="budget-period">
        <MonthPicker value={month} onChange={value => {setMonth(value); setPage(1);}}/>
        <button className="text-button" disabled={!filtered && !query} onClick={clearFilters}>Clear filters</button>
      </div>}
    </div>}
    <ErrorNote error={list.error ?? accounts.error ?? categories.error} />
    {list.isPending ? <Skeleton shape="list"/> : entries.length ? entries.slice(0, preview ? 3 : entries.length).map((entry, index) => {
      const name = entry.payee || human(entry.kind);
      const group = entry.category ? labels.get(entry.category) : ["expense","income","refund"].includes(entry.kind) ? "Uncategorized" : human(entry.kind);
      return <div key={entry.id}>
        {!preview && entry.date !== entries[index - 1]?.date && <h3 className="day-label">{entry.date === today ? "Today" : niceDay(entry.date, { weekday: "short", day: "numeric", month: "short", year: entry.date.slice(0,4) !== today.slice(0,4) ? "numeric" : undefined })}</h3>}
        <button className="record-row row-button entry-row" onClick={() => preview ? navigate(historyLink + (month ? "&" : "?") + "focus=" + entry.id) : setSelected(entry.id)}>
          <MoneyIcon name={name} category={group} kind={entry.kind}/>
          <span className={"row-label" + (entry.voided_at ? " completed" : "")}><strong>{name}</strong><small>{[entry.voided_at && "Reversed", group, preview ? niceDay(entry.date) : accountNames.get(entry.account)].filter(Boolean).join(" · ")}</small></span>
          <span className="line-amount" data-flow={transactionTone(entry)}>{format(profile, entry.amount)}</span>
        </button></div>;
    }) : <><Empty text={loanHistory ? "No loan transactions yet." : preview ? "No transactions this month." : "No matching transactions."} />
      {loanHistory ? null : filtered || query ? <button className="button secondary" onClick={clearFilters}>Clear filters</button> :
        <button className="button secondary" onClick={() => open("expense")}>Record expense</button>}</>}
    {!preview && <Pager data={list.data} page={page} setPage={setPage} />}
    {selected && <TransactionDetail id={selected} profile={profile} today={today} onClose={() => setSelected(null)} />}
  </Card>;
}

function TransactionDetail({ id, profile, today, onClose }: { id: string; profile: Profile; today: string; onClose: () => void }) {
  const path = API + "money/transactions/" + id + "/";
  const detail = useApi<Entry>(path);
  const categories = useCategories();
  const fileList = useApi<Page<Receipt>>(url("money/receipts/", {entry:id}));
  const [mode, setMode] = useState<"edit" | "refund" | "replace" | "unlink" | null>(null);
  const refresh = useRefresh();
  const entry = detail.data;
  const accounts = useAccounts();
  const account = accounts.data?.results.find(row => row.id === entry?.account)?.name;
  return <Modal title={entry?.payee || "Transaction details"} onClose={onClose}>
    <ErrorNote error={detail.error} />{detail.isPending ? <Skeleton /> : entry && <>
      <div className="detail-line"><span><MoneyIcon name={entry.payee} kind={entry.kind} category={categories.data?.results.find(row=>row.id===entry.category)?.name}/> {niceDay(entry.date)} · {human(entry.kind)}</span><strong data-flow={transactionTone(entry)}>{format(profile, entry.amount)}</strong></div>
      {entry.reconciliation_reason && <p className="form-intro muted">{entry.reconciliation_reason}</p>}
      <div className="toolbar wrap">{!entry.voided_at && <>
        <button className="button secondary" onClick={() => setMode("edit")}>Edit details</button>
        {["expense","income"].includes(entry.kind) && <button className="button secondary" onClick={() => setMode("replace")}>Correct amount</button>}
        {entry.kind === "expense" && <button className="button secondary" onClick={() => setMode("refund")}>Refund</button>}
        <button className="button secondary" onClick={() => setMode("unlink")}>Unlink payment</button>
        <RemoveRecord path={"money/transactions/"+id+"/"} label="Delete transaction" description="The amount will be reversed. A record of the reversal stays in your transaction history." onRemoved={onClose}/>
      </>}</div>
      {mode === "edit" && <Form confirmation="Transaction updated" receipt={{account, amount:entry.amount}} run={async (data)=>{await write(path, {payee:str(data,"payee"), ...(entry.kind === "income" ? {} : {category:nullable(data,"category")})},{method:"PATCH"});await refresh();}} onSuccess={() => setMode(null)}>
        <Field label={entry.kind === "income" ? "Income source" : "Paid to (optional)"}><input name="payee" defaultValue={entry.payee}/></Field>
        {entry.kind !== "income" && <Field label="Category"><Select name="category" defaultValue={entry.category ?? ""} options={categoryChoices(categories.data?.results)} placeholder="No category" /></Field>}
        </Form>}
      {(mode === "refund" || mode === "replace") && <Form confirmation={mode === "refund" ? "Refund posted" : "Transaction corrected"}
        receipt={{account, detail:entry.payee ? [entry.kind === "income" ? "Source" : "Merchant",entry.payee] : undefined}} submit={mode === "refund" ? "Post refund" : "Replace transaction"} run={async (data,key)=>{
        const body = { kind:mode === "refund" ? "refund" : entry.kind, account:entry.account, amount:str(data,"amount"), date:str(data,"date"), payee:entry.payee,
          ...(mode === "refund" ? {refund_of:id} : entry.category ? {category:entry.category} : {}) };
        await write(mode === "refund" ? API+"money/transactions/" : path+"replace/",body,{key}); await refresh();
      }} onSuccess={() => setMode(null)}><Amount defaultValue={Math.abs(Number(entry.amount)).toFixed(2)} /><DateField defaultValue={mode === "refund" ? today : entry.date} /></Form>}
      {mode === "unlink" && <div className="notice"><span>The entry stays posted while its linked payment is reopened.</span>
        <Action className="button danger" run={async ()=>{await write(path+mode+"/");await refresh();setMode(null);}}>Confirm {mode}</Action></div>}
      <h3 className="subheading">Receipts</h3>
      <ErrorNote error={fileList.error}/>
      {fileList.data?.results.map(receipt=><div className="detail-line" key={receipt.id}><span>{receipt.filename}</span>
        <RemoveRecord path={"money/receipts/"+receipt.id+"/"} label="Delete receipt"/></div>)}
      <Form confirmation="Receipt uploaded" receipt={{account, amount:entry.amount}} submit="Upload receipt" run={async (data)=>{data.set("entry",id);await write(API+"money/receipts/",data);await refresh();}}>
        <Field label="PDF, PNG or JPEG" wide><input name="file" type="file" accept="application/pdf,image/jpeg,image/png" required /></Field></Form>
    </>}
  </Modal>;
}

function Bills({ profile, today }: Pick<Props,"profile"|"today">) {
  const [tab, setTab] = useState("Payments");
  const [month, setMonth] = useState(today.slice(0, 7));
  const [page, setPage] = useState(1);
  const focus = usePlaceParam("focus");
  const { showPayment, paymentSheet } = usePaymentSheet(today);
  const [occurrence, setOccurrence] = useState<Occurrence | null>(null);
  const [schedule, setSchedule] = useState<Schedule | null>(null);
  const range = tab === "By month" ? monthRange(month) : { from: today, to: shiftDay(today, 35), arrears: "true" };
  const payments = useApi<Page<Occurrence>>(tab !== "Schedules" ? url("money/occurrences/", {...range, page:String(page)}) : null);
  const schedules = useApi<Page<Schedule>>(tab === "Schedules" ? url("money/schedules/", {page:String(page)}) : null);
  const accounts = useAccounts();
  const byId = new Map(accounts.data?.results.map(account => [account.id, account]));
  const refresh = useRefresh();
  return <>
    <SegmentedControl label="Bill views" options={["Payments", "By month", "Schedules"]}
      value={tab} onChange={label => { setTab(label); setPage(1); }}/>
    {tab === "By month" && <div className="budget-period">
      <MonthPicker value={month} onChange={value => { setMonth(value); setPage(1); }}/>
    </div>}
    <h2 className="list-title">{tab === "Payments" ? "Overdue & next 35 days" : tab === "By month" ? "Payment schedule" : "Recurring schedules"}</h2>
    <Card key={tab} className="compact-list bill-list">
      <ErrorNote error={payments.error ?? schedules.error ?? accounts.error}/>
      {tab !== "Schedules" ? payments.isPending ? <Skeleton shape="list"/> : payments.data?.results.length ? payments.data.results.map(item => {
        const paid = item.payment_status === "paid" || (item.status === "open" && Number(item.remaining) === 0);
        const status = paid ? "paid" : item.status !== "open" ? item.status : undefined;
        const amount = status ? item.amount : item.remaining;
        const accountId = paid ? item.last_payment_account ?? item.account : item.account;
        return <PaymentRow showPayment={showPayment} key={item.id + ":" + item.remaining} profile={profile} today={today}
          item={{ id:item.id, type:"occurrence", label:item.name, account_id:accountId,
            due:item.due, amount:(item.kind === "income" ? "" : "-") + amount }}
          account={accountId ? byId.get(accountId) : undefined} kind={item.kind} status={status}
          focused={focus === item.id} onDetails={() => setOccurrence(item)}/>;
      }) : <Empty text="No payments due in this period."/> : schedules.isPending ? <Skeleton shape="list"/> :
        schedules.data?.results.length ? schedules.data.results.map(item =>
          <button className="compact-row" key={item.id} onClick={() => setSchedule(item)}>
            <MoneyIcon name={item.name} kind={item.kind} category={item.biller_category}/>
            <span className="compact-label"><strong>{item.name}</strong><small>{human(item.frequency)} · {item.account && byId.get(item.account)?.name || human(item.kind)}</small></span>
            <span className="compact-price">{format(profile,item.amount)}</span><ChevronRight className="disclosure" size={14}/>
          </button>) : <Empty text="No schedules yet."/>}
      <Pager<Occurrence | Schedule> data={tab === "Schedules" ? schedules.data : payments.data} page={page} setPage={setPage}/>
    </Card>
    {paymentSheet}
    {occurrence && <Modal title={occurrence.name} onClose={()=>setOccurrence(null)}>
      <Form confirmation="Payment updated" receipt={{detail:["Payment", occurrence.name]}} run={async(data)=>{await write(API+"money/occurrences/"+occurrence.id+"/",{date:str(data,"date"),amount:str(data,"amount"),status:str(data,"status"),account:nullable(data,"account")},{method:"PATCH"});await refresh();}} onSuccess={()=>setOccurrence(null)}>
        <DateField defaultValue={occurrence.due}/><Amount defaultValue={occurrence.amount}/><AccountField accounts={accountChoices(accounts.data?.results)} value={occurrence.account??""} required={false}/>
        <Field label="Status"><Select name="status" options={opts(["open","skipped","cancelled"])} defaultValue={occurrence.status}/></Field>
      </Form>
      <RemoveRecord path={"money/occurrences/"+occurrence.id+"/"} label="Delete payment occurrence" description="This removes the scheduled occurrence. Posted payments stay in your ledger." onRemoved={()=>setOccurrence(null)}/>
    </Modal>}
    {schedule && <Modal title={schedule.name} onClose={()=>setSchedule(null)}>
      <div className="sheet-summary">
        <MoneyIcon name={schedule.name} kind={schedule.kind} category={schedule.biller_category}/>
        <span className="compact-label"><strong>{human(schedule.frequency)}</strong>
          <small>{nameFor(accounts.data?.results ?? [], schedule.account)}</small></span>
        {schedule.monthly_cost && <strong>{format(profile,schedule.monthly_cost)} / mo</strong>}
      </div>
      <Form confirmation="Schedule saved" receipt={{detail:["Schedule", schedule.name],account:schedule.account ? byId.get(schedule.account)?.name : undefined}} className="editor-form" submit="Save future payments" run={async(data)=>{
        const {name,kind,biller_category,account,category,interval,estimate,reminder_days,review_days} = schedule;
        await write(API+"money/schedules/"+schedule.id+"/replace-future/",{name,kind,biller_category,account,category,interval,estimate,reminder_days,review_days,
          amount:str(data,"amount"),starts_on:str(data,"date"),frequency:str(data,"frequency"),ends_on:nullable(data,"ends_on")});
        await refresh();
      }} onSuccess={()=>setSchedule(null)}>
        <Amount defaultValue={schedule.amount}/>
        <Field label="Repeat"><Select name="frequency" options={opts(FREQUENCIES)} defaultValue={schedule.frequency}/></Field>
        <DateField label="Starting on" defaultValue={schedule.starts_on>today?schedule.starts_on:today}/>
        <DateField name="ends_on" label="End date" defaultValue={schedule.ends_on??undefined} required={false}/>
      </Form>
      <div className="sheet-actions">
        <Action run={async()=>{await write(API+"money/schedules/"+schedule.id+"/cancel/");await refresh();setSchedule(null);}}>Cancel schedule</Action>
        <RemoveRecord path={"money/schedules/"+schedule.id+"/"} label="Delete schedule" description="This removes all occurrences of the schedule. Posted payments stay in your ledger." onRemoved={()=>setSchedule(null)}/>
      </div>
    </Modal>}
  </>;
}

function LoanHistory({ loan, profile, today, onClose }: { loan: Loan; profile: Profile; today: string; onClose:()=>void }) {
  const [selected, setSelected] = useState<string | null>(null);
  const history = useApi<{id:string;entry_id:string;entry__date:string;amount:string;ended_at:string|null}[]>(API+"money/loans/"+loan.id+"/history/");
  return <Modal title={loan.counterparty} onClose={onClose}><div className="detail-line"><span>Original principal</span><strong>{format(profile,loan.principal)}</strong></div>
    <div className="detail-line"><span>Settled since tracking began</span><strong>{format(profile,loan.amount_settled)}</strong></div><ErrorNote error={history.error}/>
    <h3 className="subheading">Payment history</h3>{history.isPending?<Skeleton/>:history.data?.length?history.data.map(entry => <button key={entry.id} className="compact-row" onClick={() => setSelected(entry.entry_id)}>
      <LoanIcon/><span className="compact-label">{niceDay(entry.entry__date)} {entry.ended_at && "· Reversed"}</span>
      <strong data-flow={entry.ended_at ? "neutral" : loan.direction === "i_owe" ? "debit" : "credit"}>{format(profile,entry.amount)}</strong>
    </button>) : <Empty text="No payments recorded."/>}
    {selected && <TransactionDetail id={selected} profile={profile} today={today} onClose={() => setSelected(null)}/>}
    <RemoveRecord path={"money/loans/"+loan.id+"/"} label="Delete loan" description="The loan is removed from your plan. Posted payments and disbursements stay in your ledger." onRemoved={onClose}/>
  </Modal>;
}
function Loans({profile, today}: Pick<Props,"profile"|"today">) {
  const [page, setPage] = useState(1);
  const accounts = useAccounts();
  const byId = new Map(accounts.data?.results.map(account => [account.id, account]));
  const { showPayment, paymentSheet } = usePaymentSheet(today);
  const [history, setHistory] = useState<Loan | null>(null);
  const focus = usePlaceParam("focus");
  const rows = useApi<Page<Loan>>(url("money/loans/", {page:String(page)}));
  const totals = useApi<{i_owe:string; owed_to_me:string}>(API+"money/loans/totals/");
  return <>
    <ErrorNote error={rows.error ?? totals.error ?? accounts.error}/>
    {totals.data && <div className="credit-summary" data-glass="lens">
      <div><span>I owe</span><strong>{format(profile, totals.data.i_owe)}</strong></div>
      <div><span>Owed to me</span><strong>{format(profile, totals.data.owed_to_me)}</strong></div>
    </div>}
    <header className="list-heading">
      <h2>Loan balances</h2>
      <AppLink className="inline-link" href="/settings/loans/history">History</AppLink>
    </header>
    <Card className="compact-list">
      {rows.isPending ? <Skeleton shape="list"/> : rows.data?.results.length ? rows.data.results.map(loan => {
        const incoming = loan.direction === "owed_to_me";
        const settled = loan.status === "settled" || Number(loan.remaining) === 0;
        return <PaymentRow showPayment={showPayment} key={loan.id + ":" + loan.remaining} profile={profile} today={today}
          item={{ id:loan.id, type:"loan", label:loan.counterparty, account_id:loan.account, due:loan.due,
            amount:(incoming ? "" : "-") + (settled ? loan.principal : loan.remaining) }}
          account={byId.get(loan.account)} status={settled ? "paid" : undefined}
          focused={focus === loan.id} onDetails={() => setHistory(loan)}/>;
      }) : <Empty text="No loans recorded."/>}
      <Pager data={rows.data} page={page} setPage={setPage}/>
    </Card>
    {paymentSheet}
    {history && <LoanHistory loan={history} profile={profile} today={today} onClose={() => setHistory(null)}/>}
  </>;
}
export function BudgetLimits({ profile, open, today }: Props) {
  const [page,setPage]=useState(1);
  const [managing,setManaging]=useState(false);
  const [editing, setEditing] = useState<Budget | null>(null);
  const refresh = useRefresh();
  const list=useApi<Page<Budget>>(url("money/budgets/",{page:String(page)}));
  const categories=useCategories();
  const names = new Map(categoryChoices(categories.data?.results).map(item => [item.value, item.label]));
  return <>
    <Card title="Budget limits" aside={<button className="inline-link text-button" onClick={() => setManaging(true)}>Categories</button>}>
      <ErrorNote error={list.error ?? categories.error}/>
      {list.isPending ? <Skeleton shape="list"/> : list.data?.results.length ? list.data.results.map(budget => {
        const name = names.get(budget.category) ?? "Category";
        return <button key={budget.id} className="record-row row-button" onClick={() => setEditing(budget)}>
          <MoneyIcon name={name}/>
          <span className="row-label"><strong>{name}</strong>
            <small>{niceDay(budget.start)} – {niceDay(budget.end)}{budget.rollover && " · Rolls over"}</small></span>
          <span className="line-amount">{format(profile,budget.limit)}</span><ChevronRight size={16}/>
        </button>;
      }) : <Empty text="Set a budget to see how spending compares."/>}
      <Pager data={list.data} page={page} setPage={setPage}/>
    </Card>
    {editing && <Modal title={names.get(editing.category) ?? "Budget"} onClose={() => setEditing(null)}>
      <div className="detail-line"><span>Remaining</span><strong>{format(profile,editing.summary.remaining)}</strong></div>
      <Form confirmation="Budget saved" submit="Save budget" run={async data => {
        await write(API + "money/budgets/" + editing.id + "/", budgetFields(data), {method:"PATCH"});
        await refresh();
      }} onSuccess={() => setEditing(null)}>
        <Amount label="Limit" defaultValue={editing.limit}/>
        <DateField label="Start date" defaultValue={editing.start}/>
        <BudgetOptions budget={editing} today={today}/>
      </Form>
      <RemoveRecord path={"money/budgets/" + editing.id + "/"} label="Delete budget" onRemoved={() => setEditing(null)}/>
    </Modal>}
    {managing&&<Modal title="Categories" onClose={()=>setManaging(false)}>
      <button className="button primary" onClick={()=>{setManaging(false);open("category");}}>Add category</button>
      {categories.data?.results.map(category=><div className="detail-line" key={category.id}><span>{category.name}</span>
        <RemoveRecord path={"money/categories/"+category.id+"/"} label="Delete category" description="This also removes its subcategories and their budget limits. Transactions stay in your ledger."/>
      </div>)}
    </Modal>}
  </>;
}
function Goals({ profile, open }: Props) {
  const accounts=useAccounts();
  const [page,setPage]=useState(1);
  const list=useApi<Page<Goal>>(url("money/goals/",{page:String(page)}));
  const { selected, select } = useFocusedRecord();
  const listed = list.data?.results.find(goal => goal.id === selected);
  const linked = useApi<Goal>(selected && !listed && !list.isPending ? API + "money/goals/" + encodeURIComponent(selected) + "/" : null);
  const chosen = listed ?? (linked.data?.id === selected ? linked.data : undefined);
  const [fundingPage, setFundingPage] = useState(1);
  const allocations=useApi<Page<Allocation>>(chosen?url("money/allocations/",{goal:chosen.id,page:String(fundingPage)}):null);
  const refresh=useRefresh();
  const goals=list.data?.results;
  return <>
    <div className="segments" role="group" aria-label="Create savings">
      <button onClick={() => open("goal")}>New goal</button>
      <button onClick={() => open("savings-project")}>New savings project</button>
    </div>
    <ErrorNote error={list.error ?? linked.error}/>
    {list.isPending ? <Skeleton shape="list"/> : !goals?.length ? <Card><Empty text="No savings goals yet."/></Card> :
      <Card className="compact-list">{goals.map(goal => {
        const funded = Number(goal.progress.funded);
        const target = Number(goal.target);
        const percent = target ? Math.min(100, Math.round(funded / target * 100)) : 0;
        const content = <>
          <GoalEmoji emoji={goal.emoji}/>
          <span className="compact-label"><strong>{goal.name}</strong>
            <small>{format(profile,funded)} of {format(profile,target)}{goal.due && " · " + niceDay(goal.due)}</small>
            <progress max={100} value={percent} aria-label="Goal funded"/>
          </span>
          <span className="goal-percent">{!profile.privacy_mode && percent + "%"}</span>
        </>;
        return goal.kind === "project"
          ? <AppLink key={goal.id} className="compact-row goal-row" href={"/tasks/savings-projects/"+goal.id}>{content}</AppLink>
          : <button key={goal.id} className="compact-row goal-row" onClick={()=>{setFundingPage(1);select(goal.id);}}>{content}</button>;
      })}</Card>}
    <Pager data={list.data} page={page} setPage={setPage}/>
    {chosen&&<Modal title={chosen.name} onClose={()=>select(null)}>
      <details className="edit-savings">
        <summary>Edit goal</summary>
        <Form confirmation="Goal saved" submit="Save goal" run={async data => {
          await write(API + "money/goals/" + chosen.id + "/", {
            name:str(data,"name"), target:str(data,"amount"), due:nullable(data,"date"),
            emoji:data.has("emoji") ? str(data,"emoji") : chosen.emoji,
          }, {method:"PATCH"});
          await refresh();
        }} onSuccess={() => select(null)}>
          <Field label="Name" wide><input name="name" required defaultValue={chosen.name}/></Field>
          <GoalEmojiPicker value={chosen.emoji}/>
          <Amount label="Target" defaultValue={chosen.target}/>
          <DateField label="Due date" defaultValue={chosen.due ?? undefined} required={false}/>
        </Form>
      </details>
      <Form confirmation="Savings recorded" receipt={{detail:["Goal",chosen.name]}} submit="Add allocation" run={async(data,key)=>{
        await write(API+"money/allocations/",{goal:chosen.id,account:str(data,"account"),amount:str(data,"amount"),
          ...(str(data,"destination")?{destination:str(data,"destination")}:{})},{key});await refresh();
      }}><Amount/><AccountField accounts={accountChoices(accounts.data?.results)}/><AccountField accounts={accountChoices(accounts.data?.results)} name="destination" label="Transfer to (optional)" required={false} value=""/></Form>
      <h3 className="subheading">Funding history</h3>
      <ErrorNote error={allocations.error}/>
      {allocations.isPending && <Skeleton/>}
      {allocations.data?.results.length === 0 && <Empty text="No funding yet."/>}
      {allocations.data?.results.map((item)=><div key={item.id} className="detail-line">
        <span>{format(profile,item.amount)}<small>{niceDay(item.created_at.slice(0,10))} · {nameFor(accounts.data?.results??[],item.account)}
          {item.destination?" → "+nameFor(accounts.data?.results??[],item.destination):""}{item.released_at?" · Released":""}</small></span>
        <RemoveRecord path={"money/allocations/"+item.id+"/"} label="Delete allocation" description="The allocation is removed. Any posted transfer stays in your ledger."/></div>)}
      <Pager data={allocations.data} page={fundingPage} setPage={setFundingPage}/>
      <RemoveRecord path={"money/goals/"+chosen.id+"/"} label="Delete savings goal" description="This releases its allocations. Posted transfers stay in your ledger." onRemoved={()=>select(null)}/>
    </Modal>}
  </>;
}

function RemoveRecord({path,label,description,onRemoved}:{path:string;label:string;description?:string;onRemoved?:()=>void}) {
  const [confirm,setConfirm]=useState(false);
  const refresh=useRefresh();
  return <>
    <button type="button" className="button danger" onClick={()=>setConfirm(true)}>{label}</button>
    {confirm&&<ConfirmDelete title={label+"?"} label={label} description={description} onClose={()=>setConfirm(false)}
      run={async()=>{await write(API+path,undefined,{method:"DELETE"});await refresh();onRemoved?.();}}/>}
  </>;
}
