"use client";

import { ArrowUpRight, ChevronRight, CreditCard, FileChart, ListTodo, Receipt, SavingsGoal, Wallet } from "./icons";
import { type CSSProperties, type MouseEvent, useState } from "react";
import { API, type Page, url, useApi, useRefresh, write } from "@/lib/api";
import { AppLink, usePlaceParam } from "@/lib/navigation";
import { cash, monthRange, niceDay, shiftDay } from "@/lib/format";
import type { CashFlow, Commitment, Profile, Task } from "@/lib/types";
import { SpendingChart } from "./dashboard";
import { Transactions } from "./money";
import { MenuRow, MonthPicker, ScreenHeader } from "./mobile";
import { MoneyIcon } from "./money-icon";
import type { QuickKind } from "./forms";
import { Card, Empty, ErrorNote, Field, Form, Select, Skeleton } from "./ui";

type BudgetRow = { id:string; label:string; spent:string; allocated:string; remaining:string };
type GoalRow = { id:string; label:string; target:string; funded:string; per_month:string };
type TaskRows = {
  completed:{id:string;title:string;completed_at:string}[];
  open:{id:string;label:string;due:string|null}[];
  carried:{task_id:string;old_due:string|null;new_due:string;created_at:string}[];
};
type Review = { from:string;to:string;budgets:{series:BudgetRow[]};cash_flow:CashFlow;tasks:TaskRows;next_priorities:string[];savings:{series:GoalRow[]}|[] };
const tabs = [["cash-flow","Cash flow"],["budget-actual","Budgets"],["upcoming","Upcoming"],["savings","Savings"],["tasks","Tasks"],["review","Review"]];

const cashSlices = [
  { key:"earned_income", label:"Earned income", color:"#2f9e87" },
  { key:"expenses", label:"Expenses", color:"#eb765f" },
  { key:"refunds", label:"Refunds", color:"#e9b852" },
  { key:"loan_movements", label:"Net loan movement", color:"#7779d8" },
  { key:"adjustments", label:"Net adjustments", color:"#5697d6" },
] as const;

const categoryColors = ["#2f9e87","#eb765f","#e9b852","#7779d8","#5697d6","#bc6a9b","#879649","#ae7544","#69768e","#c95565"];
const views = [["expenses","Expenses"],["income","Income"],["overview","Overview"]] as const;
type ChartView = typeof views[number][0];
type ChartSlice = {key:string;label:string;color:string;amount:number};

type ReportProps = { profile: Profile; today: string; open: (kind: QuickKind) => void };
const reportLinks = [
  ["/reports", "Overview"],
  ["/reports/transactions", "Transactions"],
  ["/reports/budgets", "Budgets"],
];

export function Reports({ section, ...props }: ReportProps & { section?: string }) {
  const account = usePlaceParam("account");
  const kind = usePlaceParam("kind");
  if (section === "details") return <div className="mobile-screen">
    <ScreenHeader title="Detailed reports" back={["/reports", "Analytics"]}/>
    <DetailedReports profile={props.profile} today={props.today}/>
  </div>;

  const path = section ? "/reports/" + section : "/reports";
  return <div className="mobile-screen analytics-screen">
    <ScreenHeader title="Analytics">
      <AppLink className="header-action" href="/reports/details" aria-label="Detailed reports" title="Detailed reports"><FileChart size={20}/></AppLink>
    </ScreenHeader>
    <nav className="segments" aria-label="Analytics views">
      {reportLinks.map(([href, label]) => <AppLink key={href} href={href} aria-current={path === href ? "page" : undefined}>{label}</AppLink>)}
    </nav>
    {section === "transactions" ? <>
      {account && <AppLink className="inline-link" href={"/settings/accounts?account=" + account}>Account details <ChevronRight size={16}/></AppLink>}
      <Transactions key={[account,kind].join("/")} {...props}/>
    </> : section === "budgets" ? <BudgetOverview {...props}/> : <MonthOverview {...props}/>}
  </div>;
}

function BudgetOverview({profile, today, open}: ReportProps) {
  const [month, setMonth] = useState(today.slice(0, 7));
  const budgets = useApi<{series:BudgetRow[]}>(url("reports/budget-actual/", monthRange(month)));
  return <>
    <div className="budget-period">
      <MonthPicker value={month} onChange={setMonth}/>
      <button className="button primary" onClick={()=>open("budget")}>New budget</button>
    </div>
    <ErrorNote error={budgets.error}/>
    {budgets.isPending ? <Skeleton shape="list"/> : budgets.data && <BudgetReport rows={budgets.data.series}
      format={amount => cash(amount,profile.currency,profile.privacy_mode)}/>}
    <div className="menu-group"><MenuRow href="/settings/budgets" label="Manage budgets & categories" icon={<Wallet/>}/></div>
  </>;
}

function MonthOverview({profile,today,open}: ReportProps) {
  const [view,setView] = useState<ChartView>("expenses");
  const { from, to: end } = monthRange(today.slice(0,7));
  const flow = useApi<CashFlow>(url("reports/cash-flow/", { from, to:today }));
  const budgets = useApi<{series:BudgetRow[]}>(url("reports/budget-actual/", { from, to:end }));
  const upcoming = useApi<{items:Commitment[]}>(url("reports/upcoming/", { from:today, to:end }));
  const savings = useApi<{series:GoalRow[]}>(url("reports/savings/", { from, to:end }));
  const format = (value:string|number) => cash(value,profile.currency,profile.privacy_mode);
  const budgetRows = budgets.data?.series;
  const upcomingRows = upcoming.data?.items.filter(row=>row.due>=from && row.due<=end);
  const savingsRows = savings.data?.series;

  return <>
    <Card title="Cash flow" className="month-report" aside={<span className="muted">{niceDay(from,{month:"long",year:"numeric"})}</span>}>
      <div className="cash-flow-filters" role="group" aria-label="Cash flow view">
        {views.map(([value,label])=><button type="button" key={value} aria-pressed={view===value} onClick={()=>setView(value)}>{label}</button>)}
      </div>
      <ErrorNote error={flow.error}/>{flow.isPending ? <Skeleton shape="chart"/> : flow.data && <MonthlyCashFlow key={view} flow={flow.data} view={view} format={format}/>}
    </Card>
    <section className="menu-group plan-summary">
      <ErrorNote error={budgets.error ?? upcoming.error ?? savings.error}/>
      <MenuRow href="/reports/budgets" icon={<Wallet/>} label="Budget remaining"
        value={budgetRows ? format(budgetRows.reduce((sum,row)=>sum+Number(row.remaining),0)) : "—"}/>
      <MenuRow href="/settings/bills" icon={<Receipt/>} label="Upcoming payments"
        value={upcomingRows ? format(upcomingRows.reduce((sum,row)=>sum+Math.max(0,-Number(row.amount)),0)) : "—"}/>
      <MenuRow href="/settings/goals" icon={<SavingsGoal/>} label="Set aside"
        value={savingsRows ? format(savingsRows.reduce((sum,row)=>sum+Number(row.funded),0)) : "—"}/>
    </section>
    <Transactions profile={profile} today={today} open={open} preview/>
  </>;
}

function MonthlyCashFlow({flow,view,format}:{flow:CashFlow;view:ChartView;format:(value:string|number)=>string}) {
  const [selection,setSelection] = useState<string>();
  const [hover,setHover] = useState<string>();
  const summary = ({
    expenses: {label:"Total expenses",amount:flow.totals.expenses,legend:"Expense categories",share:"expenses"},
    income: {label:"Earned income",amount:flow.totals.earned_income,legend:"Income categories",share:"income"},
    overview: {label:"Net cash flow",amount:flow.totals.net_change,legend:"Cash flow categories",share:"cash activity"},
  })[view];
  const amounts:ChartSlice[] = view === "overview" ? cashSlices.map(slice=>({...slice,amount:Number(flow.totals[slice.key])})) :
    flow.categories[view].map((category,index)=>({
      key:category.id ?? "unassigned:"+category.label,
      label:category.label, amount:Number(category.amount), color:categoryColors[index%categoryColors.length],
    }));
  const total = amounts.reduce((sum,slice) => sum + Math.abs(slice.amount), 0);
  let end = 0;
  const slices = amounts.map(slice => {
    const start = end;
    end += total ? Math.abs(slice.amount) / total * 360 : 0;
    return { ...slice, start, end };
  });
  const current = slices.find(slice => slice.key === (hover ?? selection));
  const visible = slices.filter(slice => slice.amount !== 0);
  const ring = visible.length ? "conic-gradient(" + visible.map(slice =>
    (current && current.key !== slice.key ? "color-mix(in srgb, "+slice.color+" 42%, var(--soft))" : slice.color) +
    " "+slice.start+"deg "+slice.end+"deg").join(", ") + ")" : "var(--soft)";

  function point(event:MouseEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    const x = event.clientX - box.left - box.width/2;
    const y = event.clientY - box.top - box.height/2;
    const radius = Math.hypot(x,y) / (box.width/2);
    const angle = (Math.atan2(x,-y) * 180/Math.PI + 360) % 360;
    return radius >= .73 && radius <= 1 ? visible.find(slice=>angle>=slice.start&&angle<slice.end)?.key : undefined;
  }
  return <div className="month-chart">
    <div className="cash-donut" style={{ "--ring":ring } as CSSProperties}
      onPointerMove={event=>{ if (event.pointerType==="mouse") setHover(point(event)); }} onPointerLeave={()=>setHover(undefined)}
      onClick={event=>{ const key=point(event);setSelection(selection===key?undefined:key); }}>
      <div className="donut-center"><span>{current?.label ?? summary.label}</span>
        <strong>{format(current?.amount ?? summary.amount)}</strong>
        <small>{current && total ? Math.round(Math.abs(current.amount)/total*100)+"% of "+summary.share : total ? "Month to date" : "No activity this month"}</small></div>
    </div>
    <div className="cash-legend" role="group" aria-label={summary.legend}>
      <button className="cash-slice net-slice" aria-pressed={!selection} onClick={()=>{setSelection(undefined);setHover(undefined);}}>
        <span className="slice-dot"/><span>{summary.label}</span><strong>{format(summary.amount)}</strong>
      </button>
      {slices.filter(slice => slice.amount || slice.key === "earned_income" || slice.key === "expenses").map(slice =>
        <button className="cash-slice" key={slice.key} aria-pressed={selection===slice.key}
          onPointerEnter={event=>{if (event.pointerType==="mouse") setHover(slice.key);}} onPointerLeave={()=>setHover(undefined)}
          onClick={()=>{setSelection(selection===slice.key?undefined:slice.key);setHover(undefined);}}>
          <span className="slice-dot" style={{background:slice.color}}/><span>{slice.label}</span><strong>{format(slice.amount)}</strong>
        </button>)}
    </div>
  </div>;
}

export function DetailedReports({profile,today}:{profile:Profile;today:string}) {
  const [tab,setTab]=useState("cash-flow");
  const [from,setFrom]=useState(today.slice(0,8)+"01");
  const [to,setTo]=useState(today);
  const [period,setPeriod]=useState("weekly");
  const invalid=from>to||!from||!to;
  const forRange=(kind:string)=>tab===kind&&!invalid?url("reports/"+kind+"/",{from,to}):null;
  const flow=useApi<CashFlow>(forRange("cash-flow"));
  const budgets=useApi<{series:BudgetRow[]}>(forRange("budget-actual"));
  const savings=useApi<{series:GoalRow[]}>(forRange("savings"));
  const upcoming=useApi<{items:Commitment[]}>(forRange("upcoming"));
  const tasks=useApi<TaskRows>(forRange("tasks"));
  const review=useApi<Review>(tab==="review"?API+"reviews/"+period+"/":null);
  const formatter=(value:string|number)=>cash(value,profile.currency,profile.privacy_mode);
  const current=({ "cash-flow":flow,"budget-actual":budgets,savings,upcoming,tasks,review })[tab];
  return <>
    <Field label="Report"><Select options={tabs.map(([value,label])=>({value,label}))} value={tab} onChange={setTab}/></Field>
    <div className="toolbar filters">
      {tab==="review"?<Select options={[{value:"weekly",label:"Weekly review"},{value:"monthly",label:"Monthly review"}]} value={period} onChange={setPeriod}/>:
        <><Field label="From"><input type="date" value={from} max={to||undefined} onChange={(e)=>setFrom(e.target.value)}/></Field>
          <Field label="To"><input type="date" value={to} min={from||undefined} onChange={(e)=>setTo(e.target.value)}/></Field></>}
    </div>
    <ErrorNote error={current?.error}/>{invalid&&tab!=="review"?<Empty text="Choose a valid date range."/>:current?.isPending?<Skeleton/>:null}
    {tab==="cash-flow"&&flow.data&&<><div className="tile-grid">
      {([["Earned income",flow.data.totals.earned_income],["Expenses",flow.data.totals.expenses],["Net cash flow",flow.data.totals.net_change]]).map(([label,value])=><Card key={label} title={label} aside={<CreditCard size={18}/>}><p className="metric">{formatter(value)}</p></Card>)}
    </div><Card title="Daily expenses" className="stacked"><SpendingChart days={flow.data.series.length?flow.data.series.slice(-10).map((row)=>row.date):Array.from({length:7},(_,i)=>shiftDay(to,i-6))}
      values={Object.fromEntries(flow.data.series.map((row)=>[row.date,Number(row.expenses)]))} formatter={formatter}/></Card>
      <Card title="Cash flow details" className="stacked">{[["Refunds",flow.data.totals.refunds],["Loan movements",flow.data.totals.loan_movements],["Adjustments",flow.data.totals.adjustments]].map(([label,value])=><div className="detail-line" key={label}><span>{label}</span><strong>{formatter(value)}</strong></div>)}</Card></>}
    {tab==="budget-actual"&&budgets.data&&<BudgetReport rows={budgets.data.series} format={formatter}/>}
    {tab==="savings"&&savings.data&&<Card title="Savings progress">{savings.data.series.length?savings.data.series.map((goal)=><div className="budget-row" key={goal.id}><div className="row between"><strong>{goal.label}</strong><span>{formatter(goal.funded)} / {formatter(goal.target)}</span></div>
      <progress value={Math.min(Number(goal.target),Number(goal.funded))} max={Math.max(1,Number(goal.target))} aria-label={goal.label+" funded"}/><small>{formatter(goal.per_month)} per month to target</small></div>):<Empty text="No savings goals yet."/>}</Card>}
    {tab==="upcoming"&&upcoming.data&&<Card title="Upcoming cash movements">{upcoming.data.items.length?upcoming.data.items.map((item)=><div className="record-row" key={item.id}><MoneyIcon name={item.label} kind={item.type}/>
      <div className="row-label"><strong>{item.label}</strong><small>{niceDay(item.due)}</small></div><strong>{formatter(item.amount)}</strong></div>):<Empty text="Nothing scheduled in this range."/>}</Card>}
    {tab==="tasks"&&tasks.data&&<TaskReport rows={tasks.data}/>}
    {tab==="review"&&review.data&&<><Card title={niceDay(review.data.from)+"–"+niceDay(review.data.to)}>
      {[["Earned income",review.data.cash_flow.totals.earned_income],["Expenses",review.data.cash_flow.totals.expenses],
        ["Net cash flow",review.data.cash_flow.totals.net_change]].map(([label,value])=><div key={label} className="detail-line"><span>{label}</span><strong>{formatter(value)}</strong></div>)}
      {!Array.isArray(review.data.savings) && review.data.savings.series.map(goal=><div className="detail-line" key={goal.id}><span>{goal.label}</span><strong>{formatter(goal.funded)} / {formatter(goal.target)}</strong></div>)}
    </Card><div className="detail-grid stacked"><BudgetReport rows={review.data.budgets.series} format={formatter}/><TaskReport rows={review.data.tasks}/></div>
      <Card className="stacked" title="Next week’s priorities" aside={<ArrowUpRight size={17}/>}><ReviewPriorities key={review.data.to} date={shiftDay(review.data.to,1)} selected={review.data.next_priorities}/></Card></>}
  </>;
}
function BudgetReport({rows,format}:{rows:BudgetRow[];format:(value:string)=>string}) {
  return <Card title="Budget vs. actual">{rows.length?rows.map((row)=><div className="budget-row" key={row.id}><div className="row"><MoneyIcon name={row.label}/><strong className="row-label">{row.label}</strong><span>{format(row.spent)} / {format(row.allocated)}</span></div>
    <progress value={Math.max(0,Math.min(Number(row.spent),Number(row.allocated)))} max={Math.max(1,Number(row.allocated))} aria-label={row.label+" spending"}/><small>{format(row.remaining)} remaining</small></div>):<Empty text="No budgets in this range."/>}</Card>;
}
function TaskReport({rows}:{rows:TaskRows}) {
  return <Card title="Task review" aside={<ListTodo size={17}/>}>
    <details open><summary>Open ({rows.open.length})</summary>
      {rows.open.map((row,i)=><div className="detail-line" key={row.id+i}><AppLink href={"/tasks?focus="+row.id}>{row.label}</AppLink><small>{row.due?niceDay(row.due):"No due date"}</small></div>)}
    </details>
    <details><summary>Completed ({rows.completed.length})</summary>
      {rows.completed.map((row,i)=><div className="detail-line" key={row.id+i}><AppLink href={"/tasks?focus="+row.id}>{row.title}</AppLink><small>{niceDay(row.completed_at.slice(0,10))}</small></div>)}
    </details>
    <details><summary>Carried forward ({rows.carried.length})</summary>
      {rows.carried.map((row,i)=><div className="detail-line" key={row.task_id+i}><AppLink href={"/tasks?focus="+row.task_id}>Open task</AppLink>
        <small>{row.old_due?niceDay(row.old_due)+" → ":""}{niceDay(row.new_due)}</small></div>)}
    </details>
  </Card>;
}
function ReviewPriorities({date,selected}:{date:string;selected:string[]}) {
  const tasks=useApi<Page<Task>>(API+"tasks/");
  const refresh=useRefresh();
  const [ids,setIds]=useState(selected);
  return <Form submit="Save next week’s priorities" run={async()=>{await write(API+"priorities/",{date,period:"weekly",tasks:ids},{method:"PUT"});await refresh();}}>
    {(tasks.data?.results??[]).filter((task)=>!task.completed_at).slice(0,20).map((task)=><label key={task.id} className="check-field"><input type="checkbox" role="switch" checked={ids.includes(task.id)} disabled={ids.length>=3&&!ids.includes(task.id)}
      onChange={(event)=>setIds(event.target.checked?[...ids,task.id]:ids.filter((id)=>id!==task.id))}/>{task.title}</label>)}
  </Form>;
}
