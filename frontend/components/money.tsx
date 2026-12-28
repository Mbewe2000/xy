"use client";

import { ArrowRight, CalendarClock, Check, ChevronRight, CreditCard, Landmark, ListFilter, Plus, Search, Wallet } from "lucide-react";
import { useState } from "react";
import { API, type Page, url, useApi, useRefresh, write } from "@/lib/api";
import { AppLink, navigate, useFocusedRecord, usePlaceParam } from "@/lib/navigation";
import { cash, human, niceDay, shiftDay } from "@/lib/format";
import type { Account, Allocation, Budget, Commitment, Entry, Forecast, Goal, Loan, Occurrence, Profile, Receipt, SafeToSpend, Schedule } from "@/lib/types";
import { AccountField, accountChoices, Amount, categoryChoices, DateField, FREQUENCIES, opts, SettlementForm, type QuickKind, useAccounts, useCategories } from "./forms";
import { AccountGlyph, Balance } from "./dashboard";
import { Calendar } from "./planner";
import { GoalEmoji } from "./goal-emoji";
import { ProviderLogo } from "./provider-logo";
import { providerLogos } from "@/lib/provider-logos";
import { Action, Boundary, Card, ConfirmDelete, Empty, ErrorNote, Field, Form, Heading, Modal, nullable, Pager, Select, Spinner, Status, str } from "./ui";

type Props = { profile: Profile; today: string; open: (kind: QuickKind) => void };
const sections = [
  ["accounts", "Overview"], ["transactions", "Transactions"], ["calendar", "Calendar"], ["bills", "Bills & subscriptions"], ["loans", "Loans"],
  ["budgets", "Budgets"], ["goals", "Savings goals"],
];
const actions: Record<string, [QuickKind, string]> = {
  transactions: ["expense", "Add expense"], calendar: ["event", "Add event"], bills: ["bill", "New bill"], loans: ["loan", "New loan"],
  budgets: ["budget", "New budget"], goals: ["goal", "New goal"],
};
const format = (profile: Profile, amount: number | string) => cash(amount, profile.currency, profile.privacy_mode);
const nameFor = (accounts: Account[], id: string | null) => accounts.find((account) => account.id === id)?.name ?? "Unassigned";

export function Money({ profile, today, section, open }: Props & { section: string }) {
  const accounts = useAccounts();
  const [chosen, setChosen] = useState("");
  const [showClosed, setShowClosed] = useState(false);
  const all = accounts.data?.results ?? [];
  const rows = all.filter((account) => showClosed || !account.closed_on);
  const selected = rows.find((account) => account.id === chosen) ?? rows[0];
  const [kind, label] = actions[section] ?? ["account", "Add account"];
  return <><Heading title="Money" description="Balances, payments, and dates in one place.">
    <button className="button primary" onClick={() => open(kind)}><Plus size={17} />{label}</button></Heading>
    <ErrorNote error={accounts.error} />
    {accounts.isPending ? <Spinner /> : <div className="account-rail">{rows.map((account) => <button key={account.id} className={"bank-card tone-" + all.indexOf(account) % 3}
      aria-pressed={account.id === selected?.id} onClick={() => { setChosen(account.id); if (section !== "accounts") navigate("/money", false, true); }}>
      <span className="bank-card-top"><strong>{account.name}</strong><span>{account.closed_on ? "Closed" : human(account.type)}</span></span>
      <span className="bank-card-balance"><Balance text={format(profile, account.balance)} /></span>
      <span className="bank-card-glyph">{account.provider_key && Object.hasOwn(providerLogos, account.provider_key) ?
        <ProviderLogo providerKey={account.provider_key}/> : <AccountGlyph type={account.type}/>}</span></button>)}
      {!rows.length && <button className="bank-card blank" onClick={() => open("account")}><Plus size={22} />Add your first account</button>}</div>}
    <div className="sheet">
      <nav className="tabs" aria-label="Money sections">{sections.map(([key, name]) => <AppLink inPlace key={key} href={key === "accounts" ? "/money" : "/money/" + key}
        aria-current={section === key ? "page" : undefined}>{name}</AppLink>)}</nav>
      <div hidden={section !== "calendar"}><Boundary path="calendar"><Calendar profile={profile} today={today} /></Boundary></div>
      {section === "calendar" ? null : section === "transactions" ? <Transactions profile={profile} today={today} open={open} /> :
        section === "bills" ? <Bills profile={profile} today={today} /> : section === "loans" ? <Loans profile={profile} today={today} /> :
        section === "budgets" ? <Budgets profile={profile} today={today} open={open} /> :
        section === "goals" ? <Goals profile={profile} today={today} /> : <>
          {all.some((account) => account.closed_on) && <label className="check-field show-closed"><input type="checkbox" checked={showClosed} onChange={(event) => setShowClosed(event.target.checked)} />Show closed accounts</label>}
          {selected && <AccountDetails key={selected.id} selected={selected} profile={profile} today={today} onRemoved={() => setChosen("")} />}</>}
    </div>
  </>;
}

function AccountDetails({ selected, profile, today, onRemoved }: Pick<Props, "profile" | "today"> & { selected: Account; onRemoved: () => void }) {
  const [reconcile, setReconcile] = useState(false);
  const [close, setClose] = useState(false);
  const [rename, setRename] = useState(false);
  const refresh = useRefresh();
  const route = selected ? "money/accounts/" + selected.id + "/" : "";
  const spend = useApi<SafeToSpend>(selected ? url("money/safe-to-spend/", { account_id: selected.id }) : null);
  const forecast = useApi<Forecast>(selected ? API + route + "forecast/" : null);
  return <>
    <div className="detail-grid money-details"><Card title={selected.name} aside={<Status label={selected.closed_on ? "Closed" : "Active"} tone={selected.closed_on ? "muted" : "green"} />}>
      <ErrorNote error={spend.error} />
      {spend.data && [["Balance", spend.data.balance], ["Committed", spend.data.committed], ["Protected savings", spend.data.protected_savings],
        ["Safe to spend per day", spend.data.daily_amount]].map(([label, amount]) => <div className="detail-line" key={label}><span>{label}</span><strong>{format(profile, amount)}</strong></div>)}
      <div className="toolbar account-actions"><button className="button secondary" onClick={() => setRename(true)}>Rename</button>
        {!selected.closed_on && <><button className="button secondary" onClick={() => setReconcile(true)}>Reconcile</button><button className="button secondary" onClick={() => setClose(true)}>Close account</button></>}
        <RemoveRecord key={selected.id} path={route} label="Delete account" description="An account with financial history will be closed and hidden from active accounts." onRemoved={onRemoved}/></div>
    </Card><Card title="Balance forecast"><ErrorNote error={forecast.error}/>
      {forecast.data?.next_payday && <div className="detail-line"><div><strong>Next payday</strong><small>{forecast.data.next_payday.label} · {niceDay(forecast.data.next_payday.due)}</small></div><strong className="positive">{format(profile, forecast.data.next_payday.amount)}</strong></div>}
      {forecast.data?.first_shortfall && <p className="notice error">Projected shortfall on {niceDay(forecast.data.first_shortfall)}.</p>}
      {forecast.data?.timeline.length ? forecast.data.timeline.slice(0, 8).map((row) => <div className="detail-line" key={row.date}><span>{niceDay(row.date)}</span><strong>{format(profile, row.projected)}</strong></div>)
        : <Empty text="No scheduled cash movements in this range." />}
    </Card></div>
    {reconcile && selected && <Reconcile account={selected} today={today} profile={profile} onClose={() => setReconcile(false)} />}
    {rename && selected && <Modal title="Rename account" onClose={() => setRename(false)}><Form run={async (data) => {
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
      <Form submit="Post adjustment" run={async (data,key) => {
        await write(API + "money/accounts/" + account.id + "/reconcile/", {date:preview.date, actual:preview.actual, expected:preview.expected, reason:str(data,"reason")}, {key});
        await refresh();
      }} onSuccess={onClose}><Field label="Reason" wide><input name="reason" required /></Field></Form>
      <button className="text-button" onClick={() => setPreview(undefined)}>Edit preview</button></>}
  </Modal>;
}

function Transactions({ profile, today, open }: Props) {
  const [query, setQuery] = useState("");
  const [kind, setKind] = useState("");
  const [category, setCategory] = useState("");
  const [account, setAccount] = useState("");
  const [status, setStatus] = useState("");
  const [page, setPage] = useState(1);
  const { selected, select: setSelected } = useFocusedRecord();
  const path = url("money/transactions/", { page: String(page), q: query, account, kind, status, category_group: category });
  const list = useApi<Page<Entry>>(path);
  const accounts = useAccounts();
  const categories = useCategories();
  const choices = categoryChoices(categories.data?.results);
  const labels = new Map(choices.map(choice=>[choice.value,choice.label]));
  const entries = list.data?.results ?? [];
  const accountRows = accounts.data?.results ?? [];
  const [filtering, setFiltering] = useState(false);
  return <Card title="Transaction history">
    <div className={"toolbar filters entry-filters" + (filtering ? " open" : "")}><button type="button" className="icon-btn filter-toggle" aria-label="Filters" aria-expanded={filtering} onClick={() => setFiltering(!filtering)}><ListFilter size={18} /></button><label className="filter-search"><Search size={17} /><input aria-label="Search transactions" placeholder="Search payee or category" value={query} onChange={(e) => { setQuery(e.target.value); setPage(1); }} /></label>
      <Select placeholder="All accounts" value={account} onChange={(value)=>{setAccount(value);setPage(1);}}
        options={(accounts.data?.results ?? []).map((row)=>({value:row.id,label:row.name}))} />
      <Select placeholder="All types" value={kind} onChange={(value)=>{setKind(value);setPage(1);}}
        options={[{value:"expense",label:"Expenses"},{value:"income",label:"Income"},...opts(["refund","transfer","loan","fee","adjustment"])]} />
      <Select placeholder="All categories" value={category} onChange={(value)=>{setCategory(value);setPage(1);}}
        options={[...choices,{value:"uncategorized",label:"Uncategorized"}]}/>
      <Select placeholder="Posted" value={status} onChange={(value)=>{setStatus(value);setPage(1);}} options={opts(["all","voided"])} />
    </div>
    <ErrorNote error={list.error ?? accounts.error ?? categories.error} />
    {list.isPending ? <div className="table-loader"><Spinner /></div> : entries.length ? entries.map((entry, index) => {
      const name = entry.payee || human(entry.kind);
      const owner = accountRows.findIndex((row) => row.id === entry.account);
      const group = entry.category ? labels.get(entry.category) : ["expense","income","refund"].includes(entry.kind) ? "Uncategorized" : human(entry.kind);
      return <div key={entry.id}>
        {entry.date !== entries[index - 1]?.date && <h3 className="day-label">{entry.date === today ? "Today" : niceDay(entry.date, { weekday: "short", day: "numeric", month: "short" })}</h3>}
        <button className="record-row row-button entry-row" onClick={() => setSelected(entry.id)}>
          <span className="entry-mark">{[...name][0].toUpperCase()}{owner >= 0 && <i className={"tone-" + owner % 3} />}</span>
          <span className={"row-label" + (entry.voided_at ? " completed" : "")}><strong>{name}</strong><small>{[entry.voided_at && "Reversed", group, accountRows[owner]?.name].filter(Boolean).join(" · ")}</small></span>
          <span className={"line-amount" + (Number(entry.amount) > 0 && !entry.voided_at ? " positive" : "")}>{format(profile, entry.amount)}</span>
        </button></div>;
    }) : <><Empty text="No matching transactions." /><button className="button secondary" onClick={() => open("expense")}>Record expense</button></>}
    <Pager data={list.data} page={page} setPage={setPage} />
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
  return <Modal title={entry?.payee || "Transaction details"} onClose={onClose}>
    <ErrorNote error={detail.error} />{detail.isPending ? <Spinner /> : entry && <>
      <div className="detail-line"><span>{niceDay(entry.date)} · {human(entry.kind)}</span><strong>{format(profile, entry.amount)}</strong></div>
      {entry.reconciliation_reason && <p className="form-intro muted">{entry.reconciliation_reason}</p>}
      <div className="toolbar wrap">{!entry.voided_at && <>
        <button className="button secondary" onClick={() => setMode("edit")}>Edit details</button>
        {["expense","income"].includes(entry.kind) && <button className="button secondary" onClick={() => setMode("replace")}>Correct amount</button>}
        {entry.kind === "expense" && <button className="button secondary" onClick={() => setMode("refund")}>Refund</button>}
        <button className="button secondary" onClick={() => setMode("unlink")}>Unlink payment</button>
        <RemoveRecord path={"money/transactions/"+id+"/"} label="Delete transaction" description="The amount will be reversed. A record of the reversal stays in your transaction history." onRemoved={onClose}/>
      </>}</div>
      {mode === "edit" && <Form run={async (data)=>{await write(path, {payee:str(data,"payee"),category:nullable(data,"category")},{method:"PATCH"});await refresh();}} onSuccess={() => setMode(null)}>
        <Field label="Payee"><input name="payee" defaultValue={entry.payee} /></Field><Field label="Category"><Select name="category" defaultValue={entry.category ?? ""} options={categoryChoices(categories.data?.results)} placeholder="No category" /></Field>
        </Form>}
      {(mode === "refund" || mode === "replace") && <Form submit={mode === "refund" ? "Post refund" : "Replace transaction"} run={async (data,key)=>{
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
      <Form submit="Upload receipt" run={async (data)=>{data.set("entry",id);await write(API+"money/receipts/",data);await refresh();}}>
        <Field label="PDF, PNG or JPEG" wide><input name="file" type="file" accept="application/pdf,image/jpeg,image/png" required /></Field></Form>
    </>}
  </Modal>;
}

function Bills({ profile, today }: Pick<Props,"profile"|"today">) {
  const [tab,setTab] = useState("upcoming");
  const [page,setPage] = useState(1);
  const focus = usePlaceParam("focus");
  const [occurrence,setOccurrence] = useState<Occurrence | null>(null);
  const [schedule,setSchedule] = useState<Schedule | null>(null);
  const [payment,setPayment] = useState<Commitment | null>(null);
  const upcoming = useApi<Page<Occurrence>>(tab === "upcoming" ? url("money/occurrences/", {from:today,to:shiftDay(today,35),arrears:"true",page:String(page)}) : null);
  const schedules = useApi<Page<Schedule>>(tab === "schedules" ? url("money/schedules/",{page:String(page)}) : null);
  const accounts = useAccounts();
  const refresh = useRefresh();
  return <Card title={tab === "upcoming" ? "Scheduled payments" : "Recurring schedules"} aside={<Select options={opts(["upcoming","schedules"])} value={tab} onChange={(value)=>{setTab(value);setPage(1);}} />}>
    <ErrorNote error={upcoming.error ?? schedules.error} />
    {tab === "upcoming" ? upcoming.isPending ? <Spinner/> : upcoming.data?.results.length ? upcoming.data.results.map((item) => <div key={item.id} className={"record-row"+(focus===item.id?" highlighted":"")}>
      <span className="tile-icon small tint-0"><CreditCard size={18}/></span>
      <button className="row-label table-link" onClick={()=>setOccurrence(item)}>
        <span><strong>{item.name}</strong><span className="payment-context">
          <small>{niceDay(item.due)} · {nameFor(accounts.data?.results??[],item.account)}</small>
          {item.payment_status!=="paid" && <PaymentBadge status={item.payment_status}/>}
        </span></span>
      </button>
      {item.payment_status==="paid" ? <PaymentBadge status="paid"/> : <strong className="line-amount">{format(profile,item.remaining)}</strong>}
      {item.status==="open" && Number(item.remaining)>0 && <button className="button secondary" onClick={()=>setPayment({id:item.id,type:"occurrence",label:item.name,account_id:item.account,due:item.due,amount:(item.kind==="income"?"":"-")+item.remaining})}>{item.kind==="income"?"Receive":"Pay"}</button>}
    </div>) : <Empty text="No payments found." /> : schedules.isPending ? <Spinner/> : schedules.data?.results.length ? schedules.data.results.map((item)=><button className="record-row row-button" key={item.id} onClick={()=>setSchedule(item)}>
      <span className="tile-icon small tint-0"><CreditCard size={18}/></span><span className="row-label"><strong>{item.name}</strong><small>{human(item.kind)} · {human(item.frequency)}</small></span>
      <span className="line-amount">{format(profile,item.amount)}</span><ChevronRight size={17}/></button>) : <Empty text="No recurring schedules yet." />}
    <Pager data={tab==="upcoming"?upcoming.data as Page<Occurrence|Schedule>:schedules.data as Page<Occurrence|Schedule>} page={page} setPage={setPage}/>
    {payment && <SettlementForm item={payment} today={today} onClose={()=>setPayment(null)} />}
    {occurrence && <Modal title={occurrence.name} onClose={()=>setOccurrence(null)}>
      <Form run={async(data)=>{await write(API+"money/occurrences/"+occurrence.id+"/",{date:str(data,"date"),amount:str(data,"amount"),status:str(data,"status"),account:nullable(data,"account")},{method:"PATCH"});await refresh();}} onSuccess={()=>setOccurrence(null)}>
        <DateField defaultValue={occurrence.due}/><Amount defaultValue={occurrence.amount}/><AccountField accounts={accountChoices(accounts.data?.results)} value={occurrence.account??""} required={false}/>
        <Field label="Status"><Select name="status" options={opts(["open","skipped","cancelled"])} defaultValue={occurrence.status}/></Field>
      </Form>
      <RemoveRecord path={"money/occurrences/"+occurrence.id+"/"} label="Delete payment occurrence" description="This removes the scheduled occurrence. Posted payments stay in your ledger." onRemoved={()=>setOccurrence(null)}/>
    </Modal>}
    {schedule && <Modal title={schedule.name} onClose={()=>setSchedule(null)}>
      {schedule.monthly_cost && <div className="detail-line"><span>Estimated monthly cost</span><strong>{format(profile,schedule.monthly_cost)}</strong></div>}
      <Form submit="Replace future occurrences" run={async(data)=>{
        const {id: _id, monthly_cost: _cost, ...fields} = schedule;
        const {name,kind,biller_category,account,category,interval,estimate,reminder_days,review_days} = fields;
        await write(API+"money/schedules/"+schedule.id+"/replace-future/",{name,kind,biller_category,account,category,interval,estimate,reminder_days,review_days,
          amount:str(data,"amount"),starts_on:str(data,"date"),frequency:str(data,"frequency"),ends_on:nullable(data,"ends_on")});
        await refresh();
      }} onSuccess={()=>setSchedule(null)}><DateField label="Change starting on" defaultValue={schedule.starts_on>today?schedule.starts_on:today}/><Amount defaultValue={schedule.amount}/>
        <Field label="Repeat"><Select name="frequency" options={opts(FREQUENCIES)} defaultValue={schedule.frequency}/></Field><DateField name="ends_on" label="End date" defaultValue={schedule.ends_on??undefined} required={false}/></Form>
      <div className="toolbar wrap">
        <Action run={async()=>{await write(API+"money/schedules/"+schedule.id+"/cancel/");await refresh();setSchedule(null);}}>Cancel schedule</Action>
        <RemoveRecord path={"money/schedules/"+schedule.id+"/"} label="Delete schedule" description="This removes all occurrences of the schedule. Posted payments stay in your ledger." onRemoved={()=>setSchedule(null)}/>
      </div>
    </Modal>}
  </Card>;
}

function PaymentBadge({status}:{status:string}) {
  return <span className={"payment-badge payment-"+status}>
    {status==="upcoming" && <CalendarClock size={12} aria-hidden="true"/>}
    {status==="paid" && <Check size={13} aria-hidden="true"/>}
    {human(status)}
  </span>;
}

function LoanHistory({ loan, profile, onClose }: { loan: Loan; profile: Profile; onClose:()=>void }) {
  const history = useApi<{id:string;entry__date:string;amount:string;ended_at:string|null}[]>(API+"money/loans/"+loan.id+"/history/");
  return <Modal title={loan.counterparty} onClose={onClose}><div className="detail-line"><span>Original principal</span><strong>{format(profile,loan.principal)}</strong></div>
    <div className="detail-line"><span>Settled since tracking began</span><strong>{format(profile,loan.amount_settled)}</strong></div><ErrorNote error={history.error}/>
    <h3 className="subheading">Payment history</h3>{history.isPending?<Spinner/>:history.data?.length?history.data.map((entry)=><div key={entry.id} className="detail-line">
      <span>{niceDay(entry.entry__date)} {entry.ended_at && "· Reversed"}</span><strong>{format(profile,entry.amount)}</strong></div>):<Empty text="No payments recorded."/>}
    <RemoveRecord path={"money/loans/"+loan.id+"/"} label="Delete loan" description="The loan is removed from your plan. Posted payments and disbursements stay in your ledger." onRemoved={onClose}/>
  </Modal>;
}
function Loans({ profile,today }: Pick<Props,"profile"|"today">) {
  const [page,setPage]=useState(1);
  const [pay,setPay]=useState<Commitment|null>(null);
  const [history,setHistory]=useState<Loan|null>(null);
  const focus=usePlaceParam("focus");
  const rows=useApi<Page<Loan>>(url("money/loans/",{page:String(page)}));
  const totals=useApi<{i_owe:string;owed_to_me:string}>(API+"money/loans/totals/");
  return <><div className="detail-grid"><Card title="I owe"><p className="metric">{format(profile,totals.data?.i_owe??"0")}</p></Card><Card title="Owed to me"><p className="metric">{format(profile,totals.data?.owed_to_me??"0")}</p></Card></div>
    <Card title="Loan balances" className="stacked"><ErrorNote error={rows.error??totals.error}/>
      {rows.isPending?<Spinner/>:rows.data?.results.length?rows.data.results.map((loan)=><div key={loan.id} className={"record-row"+(focus===loan.id?" highlighted":"")}>
        <span className="tile-icon tint-1 small"><Landmark size={17}/></span><button className="row-label table-link" onClick={()=>setHistory(loan)}><span>
          <strong>{loan.counterparty}</strong><span className="payment-context">
            <small>{loan.direction==="i_owe"?"I owe":"Owed to me"} · {niceDay(loan.due)}</small>
            {loan.status!=="settled" && <PaymentBadge status={loan.status==="overdue"?"overdue":loan.due===today?"due_today":"upcoming"}/>}
          </span></span></button>
        {loan.status==="settled"?<PaymentBadge status="paid"/>:<strong className="line-amount">{format(profile,loan.remaining)}</strong>}
        {Number(loan.remaining)>0&&<button className="button secondary" onClick={()=>setPay({id:loan.id,type:"loan",label:loan.counterparty,account_id:loan.account,due:loan.due,amount:(loan.direction==="i_owe"?"-":"")+loan.remaining})}>{loan.direction==="i_owe"?"Pay":"Receive"}</button>}
      </div>):<Empty text="No loans recorded."/>}<Pager data={rows.data} page={page} setPage={setPage}/>
    </Card>{pay&&<SettlementForm item={pay} today={today} onClose={()=>setPay(null)}/>}
    {history&&<LoanHistory loan={history} profile={profile} onClose={()=>setHistory(null)}/>}</>;
}
function Budgets({ profile,open }: Props) {
  const [page,setPage]=useState(1);
  const [managing,setManaging]=useState(false);
  const list=useApi<Page<Budget>>(url("money/budgets/",{page:String(page)}));
  const categories=useCategories();
  return <Card title="Budget limits" aside={<button className="button secondary" onClick={()=>setManaging(true)}>Manage categories</button>}>
    <ErrorNote error={list.error??categories.error}/>{list.isPending?<Spinner/>:list.data?.results.length?list.data.results.map((budget)=><div key={budget.id} className="budget-row">
      <div className="row between"><strong>{categories.data?.results.find((category)=>category.id===budget.category)?.name??"Category"}</strong><span>{format(profile,budget.summary.spent)} / {format(profile,budget.summary.allocated)}</span></div>
      <progress max={Number(budget.summary.allocated)} value={Math.max(0,Math.min(Number(budget.summary.allocated),Number(budget.summary.spent)))} aria-label="Budget spent"/>
      <div className="row between"><small>{niceDay(budget.start)}–{niceDay(budget.end)}{budget.rollover?" · Rolls over":""}</small><small>{format(profile,budget.summary.remaining)} remaining</small></div>
      <RemoveRecord path={"money/budgets/"+budget.id+"/"} label="Delete budget"/>
    </div>):<Empty text="Set a budget to see how spending compares."/>}
    <Pager data={list.data} page={page} setPage={setPage}/>
    {managing&&<Modal title="Categories" onClose={()=>setManaging(false)}>
      <button className="button primary" onClick={()=>{setManaging(false);open("category");}}>Add category</button>
      {categories.data?.results.map(category=><div className="detail-line" key={category.id}><span>{category.name}</span>
        <RemoveRecord path={"money/categories/"+category.id+"/"} label="Delete category" description="This also removes its subcategories and their budget limits. Transactions stay in your ledger."/>
      </div>)}
    </Modal>}
  </Card>;
}
function Goals({ profile }: Pick<Props,"profile"|"today">) {
  const accounts=useAccounts();
  const [page,setPage]=useState(1);
  const list=useApi<Page<Goal>>(url("money/goals/",{page:String(page)}));
  const [chosen,setChosen]=useState<Goal|null>(null);
  const allocations=useApi<Page<Allocation>>(chosen?url("money/allocations/",{goal:chosen.id}):null);
  const refresh=useRefresh();
  const goals=list.data?.results;
  return <><ErrorNote error={list.error??allocations.error}/><div className="tile-grid">
    {goals?.map((goal)=><Card key={goal.id} title={goal.name} aside={goal.emoji ? <GoalEmoji emoji={goal.emoji}/> : <Wallet size={18} aria-hidden="true"/>}>
      <p className="metric">{format(profile,goal.progress.funded)}</p><p className="muted">of {format(profile,goal.target)}{goal.due?" · "+niceDay(goal.due):""}</p>
      <progress max={Number(goal.target)} value={Math.min(Number(goal.target),Number(goal.progress.funded))} aria-label="Goal funded"/>
      {goal.kind === "project" ? <AppLink className="button secondary goal-action" href={"/tasks/savings-projects/"+goal.id}>Manage project savings <ArrowRight size={15}/></AppLink> : <button className="button secondary goal-action" onClick={()=>setChosen(goal)}>Manage savings <ArrowRight size={15}/></button>}
    </Card>)}</div>{list.isPending?<Spinner/>:!goals?.length&&<Card><Empty text="No savings goals yet."/></Card>}
    <Pager data={list.data} page={page} setPage={setPage}/>
    {chosen&&<Modal title={chosen.name} onClose={()=>setChosen(null)}>
      <Form submit="Add allocation" run={async(data,key)=>{
        await write(API+"money/allocations/",{goal:chosen.id,account:str(data,"account"),amount:str(data,"amount"),
          ...(str(data,"destination")?{destination:str(data,"destination")}:{})},{key});await refresh();
      }}><Amount/><AccountField accounts={accountChoices(accounts.data?.results)}/><AccountField accounts={accountChoices(accounts.data?.results)} name="destination" label="Transfer to (optional)" required={false} value=""/></Form>
      <h3 className="subheading">Funding history</h3>{allocations.data?.results.map((item)=><div key={item.id} className="detail-line">
        <span>{format(profile,item.amount)}<small>{niceDay(item.created_at.slice(0,10))} · {nameFor(accounts.data?.results??[],item.account)}
          {item.destination?" → "+nameFor(accounts.data?.results??[],item.destination):""}{item.released_at?" · Released":""}</small></span>
        <RemoveRecord path={"money/allocations/"+item.id+"/"} label="Delete allocation" description="The allocation is removed. Any posted transfer stays in your ledger."/></div>)}
      <RemoveRecord path={"money/goals/"+chosen.id+"/"} label="Delete savings goal" description="This releases its allocations. Posted transfers stay in your ledger." onRemoved={()=>setChosen(null)}/>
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
