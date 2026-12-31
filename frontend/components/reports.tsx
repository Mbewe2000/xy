"use client";

import { ArrowUpRight, ChevronLeft, ChevronRight, CreditCard, FileChart, ListTodo, Receipt, SavingsGoal, Wallet } from "./icons";
import { type CSSProperties, type MouseEvent, useState } from "react";
import { API, type Page, url, useApi, useRefresh, write } from "@/lib/api";
import { AppLink, navigate, usePlaceParam } from "@/lib/navigation";
import { cash, monthRange, niceDay, reportPresets, reportRange, shiftDay, type ReportPreset } from "@/lib/format";
import type { CashFlow, Commitment, Profile, Task } from "@/lib/types";
import { SpendingChart } from "./dashboard";
import { BudgetLimits, Transactions } from "./money";
import { MenuRow, MonthPicker, ScreenHeader } from "./mobile";
import { MoneyIcon } from "./money-icon";
import type { QuickKind } from "./forms";
import { Card, Empty, ErrorNote, Field, Form, Select, Skeleton } from "./ui";

type BudgetRow = { id:string; label:string; spent:string; period_spent:string; allocated:string; remaining:string };
type GoalRow = { id:string; label:string; target:string; funded:string; per_month:string; period_added?:string };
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
  const requested = usePlaceParam("month");
  const current = props.today.slice(0, 7);
  const past = requested && /^\d{4}-(0[1-9]|1[0-2])$/.test(requested) && requested >= "0001-01" && requested < current
    ? requested : "";
  const suffix = past ? "?month=" + past : "";
  if (section === "details") return <div className="mobile-screen">
    <ScreenHeader title="Detailed reports" back={["/reports" + suffix, "Analytics"]}/>
    <DetailedReports key={past} profile={props.profile} today={props.today} initialMonth={past}/>
  </div>;

  const path = section ? "/reports/" + section : "/reports";
  return <div className="mobile-screen analytics-screen">
    <ScreenHeader title="Analytics">
      <AppLink className="header-action" href={"/reports/details" + suffix} aria-label="Detailed reports" title="Detailed reports"><FileChart size={20}/></AppLink>
    </ScreenHeader>
    <nav className="segments" aria-label="Analytics views">
      {reportLinks.map(([href, label]) => <AppLink key={href} href={href + suffix} aria-current={path === href ? "page" : undefined}>{label}</AppLink>)}
    </nav>
    {section === "transactions" ? <>
      {account && <AppLink className="inline-link" href={"/settings/accounts?account=" + account}>Account details <ChevronRight size={16}/></AppLink>}
      <Transactions key={[account,kind,past].join("/")} {...props} initialMonth={past}/>
    </> : section === "budgets" ? <BudgetOverview key={past} {...props} initialMonth={past || current}/> :
      <MonthOverview {...props} month={past || current}/>}
  </div>;
}

function BudgetOverview({profile, today, open, initialMonth}: ReportProps & {initialMonth:string}) {
  const [month, setMonth] = useState(initialMonth);
  const budgets = useApi<{series:BudgetRow[]}>(url("reports/budget-actual/", monthRange(month)));
  return <>
    <div className="budget-period">
      <MonthPicker value={month} onChange={setMonth}/>
      <button className="button primary" onClick={()=>open("budget")}>New budget</button>
    </div>
    <ErrorNote error={budgets.error}/>
    {budgets.isPending ? <Skeleton shape="list"/> : budgets.data && <BudgetReport rows={budgets.data.series}
      format={amount => cash(amount,profile.currency,profile.privacy_mode)}/>}
    <BudgetLimits profile={profile} today={today} open={open}/>
  </>;
}

function MonthOverview({profile,today,open,month}: ReportProps & {month:string}) {
  const [view,setView] = useState<ChartView>("expenses");
  const { from, to } = monthRange(month);
  const current = month === today.slice(0,7);
  const flow = useApi<CashFlow>(url("reports/cash-flow/", { from, to:current ? today : to }));
  function changeMonth(direction: -1 | 1) {
    const next = shiftDay(direction === -1 ? from : to, direction).slice(0,7);
    navigate(next < today.slice(0,7) ? "/reports?month=" + next : "/reports", true);
  }
  return <>
    <Card title="Cash flow" className="month-report" aside={
      <div className="analytics-month" role="group" aria-label="Report month">
        <button type="button" aria-label="Previous month" disabled={month === "0001-01"} onClick={() => changeMonth(-1)}>
          <ChevronLeft size={16}/>
        </button>
        <span aria-live="polite">{niceDay(from,{month:"long",year:"numeric"})}</span>
        <button type="button" aria-label="Next month" disabled={current} onClick={() => changeMonth(1)}>
          <ChevronRight size={16}/>
        </button>
      </div>}>
      <div className="cash-flow-filters" role="group" aria-label="Cash flow view">
        {views.map(([value,label])=><button type="button" key={value} aria-pressed={view===value} onClick={()=>setView(value)}>{label}</button>)}
      </div>
      <ErrorNote error={flow.error}/>{flow.isPending ? <Skeleton shape="chart"/> : flow.data &&
        <MonthlyCashFlow key={month+view} flow={flow.data} view={view} currentMonth={current}
          format={amount => cash(amount,profile.currency,profile.privacy_mode)}/>}
    </Card>
    {current ? <CurrentPlan profile={profile} today={today}/> : flow.data &&
      <CashTotals flow={flow.data} format={amount => cash(amount,profile.currency,profile.privacy_mode)}/>}
    <Transactions profile={profile} today={today} open={open} preview initialMonth={current ? "" : month}/>
  </>;
}

function CurrentPlan({profile,today}: Pick<ReportProps,"profile"|"today">) {
  const { from, to: end } = monthRange(today.slice(0,7));
  const budgets = useApi<{series:BudgetRow[]}>(url("reports/budget-actual/", { from, to:end }));
  const upcoming = useApi<{items:Commitment[]}>(url("reports/upcoming/", { from:today, to:end }));
  const savings = useApi<{series:GoalRow[]}>(url("reports/savings/", { from, to:end }));
  const format = (value:string|number) => cash(value,profile.currency,profile.privacy_mode);
  const budgetRows = budgets.data?.series;
  const upcomingRows = upcoming.data?.items.filter(row=>row.due>=from && row.due<=end);
  const savingsRows = savings.data?.series;

  return <section className="menu-group plan-summary">
      <ErrorNote error={budgets.error ?? upcoming.error ?? savings.error}/>
      <MenuRow href="/reports/budgets" icon={<Wallet/>} label="Budget remaining"
        value={budgetRows ? format(budgetRows.reduce((sum,row)=>sum+Number(row.remaining),0)) : "—"}/>
      <MenuRow href="/settings/bills" icon={<Receipt/>} label="Upcoming payments"
        value={upcomingRows ? format(upcomingRows.reduce((sum,row)=>sum+Math.max(0,-Number(row.amount)),0)) : "—"}/>
      <MenuRow href="/settings/goals" icon={<SavingsGoal/>} label="Set aside"
        value={savingsRows ? format(savingsRows.reduce((sum,row)=>sum+Number(row.funded),0)) : "—"}/>
    </section>;
}

function CashTotals({flow,format}:{flow:CashFlow;format:(value:string|number)=>string}) {
  const {earned_income, expenses, net_change} = flow.totals;
  return <Card className="report-totals">
    {[["Earned income",earned_income],["Expenses",expenses],["Net cash flow",net_change]].map(([label,value]) =>
      <div key={label} className="detail-line"><span className="row"><CreditCard size={15}/>{label}</span><strong>{format(value)}</strong></div>)}
  </Card>;
}

function MonthlyCashFlow({flow,view,format,currentMonth}:{flow:CashFlow;view:ChartView;format:(value:string|number)=>string;currentMonth:boolean}) {
  const [selection,setSelection] = useState<string>();
  const [expanded,setExpanded] = useState(false);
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
  const legend = slices.filter(slice => slice.amount || slice.key === "earned_income" || slice.key === "expenses");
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
      <div className="donut-center" key={current?.key ?? "total"}><span>{current?.label ?? summary.label}</span>
        <strong>{format(current?.amount ?? summary.amount)}</strong>
        <small>{current && total ? Math.round(Math.abs(current.amount)/total*100)+"% of "+summary.share : total ? (currentMonth ? "Month to date" : "Full month") : "No activity this month"}</small></div>
    </div>
    <div className="cash-legend" role="group" aria-label={summary.legend}>
      {(expanded ? legend : legend.slice(0,5)).map(slice =>
        <button className="cash-slice" key={slice.key} aria-pressed={selection===slice.key}
          onPointerEnter={event=>{if (event.pointerType==="mouse") setHover(slice.key);}} onPointerLeave={()=>setHover(undefined)}
          onClick={()=>{setSelection(selection===slice.key?undefined:slice.key);setHover(undefined);}}>
          <span className="slice-dot" style={{background:slice.color}}/><span>{slice.label}
            {total > 0 && <small>{Math.round(Math.abs(slice.amount)/total*100)}%</small>}</span>
          <strong>{format(slice.amount)}</strong>
        </button>)}
      {legend.length > 5 && <button className="button" aria-expanded={expanded} onClick={() => {
        setSelection(undefined); setHover(undefined); setExpanded(!expanded);
      }}>{expanded ? "Show less" : "Show " + (legend.length - 5) + " more"}</button>}
    </div>
  </div>;
}

export function DetailedReports({profile,today,initialMonth}:{profile:Profile;today:string;initialMonth?:string}) {
  const [tab,setTab]=useState("cash-flow");
  const [preset, setPreset] = useState<ReportPreset>(initialMonth ? "Custom" : "30D");
  const [custom, setCustom] = useState(() => initialMonth ? monthRange(initialMonth) : null);
  const forward = tab === "upcoming";
  const anchor = initialMonth ? monthRange(initialMonth)[forward ? "from" : "to"] : today;
  const {from, to} = preset === "Custom" ? custom! : reportRange(preset, anchor, forward);
  const [period,setPeriod]=useState("weekly");
  const invalid = !from || !to || from > to || Date.parse(to) - Date.parse(from) > 366 * 86400000;
  const forRange=(kind:string)=>tab===kind&&!invalid?url("reports/"+kind+"/",{from,to}):null;
  const flow=useApi<CashFlow>(forRange("cash-flow"));
  const budgets=useApi<{series:BudgetRow[]}>(forRange("budget-actual"));
  const savings=useApi<{series:GoalRow[]}>(forRange("savings"));
  const upcoming=useApi<{items:Commitment[]}>(forRange("upcoming"));
  const scheduled = upcoming.data?.items.filter(item => item.due >= from && item.due <= to);
  const tasks=useApi<TaskRows>(forRange("tasks"));
  const review=useApi<Review>(tab==="review"?API+"reviews/"+period+"/":null);
  const formatter=(value:string|number)=>cash(value,profile.currency,profile.privacy_mode);
  const current=({ "cash-flow":flow,"budget-actual":budgets,savings,upcoming,tasks,review })[tab];
  return <>
    <Field label="Report"><Select options={tabs.map(([value,label])=>({value,label}))} value={tab} onChange={setTab}/></Field>
    {tab === "review" ? <Select options={[{value:"weekly",label:"Weekly review"},{value:"monthly",label:"Monthly review"}]} value={period} onChange={setPeriod}/> :
      <>
        <div className="segments report-presets" role="group" aria-label="Date range">
          {reportPresets.map(option => <button key={option} type="button" aria-pressed={preset === option}
            onClick={() => {
              if (option === "Custom" && !custom) setCustom({from, to});
              setPreset(option);
            }}>{option}</button>)}
        </div>
        {preset === "Custom" ? <div className="report-period">
          <Field label="From"><input type="date" value={from} max={to || undefined} onChange={e => setCustom({from:e.target.value, to})}/></Field>
          <Field label="To"><input type="date" value={to} min={from || undefined} onChange={e => setCustom({from, to:e.target.value})}/></Field>
        </div> : <small className="report-dates" aria-live="polite">
          {niceDay(from, {day:"numeric", month:"short", year:"numeric"})}
          {from !== to && " – " + niceDay(to, {day:"numeric", month:"short", year:"numeric"})}
        </small>}
      </>}
    <ErrorNote error={current?.error}/>{invalid&&tab!=="review"?<Empty text="Choose a valid range of up to 367 days."/>:current?.isPending?<Skeleton/>:null}
    {tab==="cash-flow"&&flow.data&&<><CashTotals flow={flow.data} format={formatter}/>
    <SpendingChart from={from} to={to} series={flow.data.series} formatter={formatter}/>
      <Card title="Cash flow details" className="stacked">{[["Refunds",flow.data.totals.refunds],["Loan movements",flow.data.totals.loan_movements],["Adjustments",flow.data.totals.adjustments]].map(([label,value])=><div className="detail-line" key={label}><span>{label}</span><strong>{formatter(value)}</strong></div>)}</Card></>}
    {tab==="budget-actual"&&budgets.data&&<BudgetReport rows={budgets.data.series} format={formatter} showPeriod/>}
    {tab==="savings"&&savings.data&&<Card title="Savings progress">{savings.data.series.length?savings.data.series.map((goal)=><div className="budget-row" key={goal.id}><div className="row between"><strong>{goal.label}</strong><span>{formatter(goal.funded)} / {formatter(goal.target)}</span></div>
      <progress value={Math.min(Number(goal.target),Number(goal.funded))} max={Math.max(1,Number(goal.target))} aria-label={goal.label+" funded"}/>
      {goal.period_added != null && <small>{formatter(goal.period_added)} added in this range</small>}
      <small>{formatter(goal.per_month)} per month to target</small></div>):<Empty text="No savings goals yet."/>}</Card>}
    {tab==="upcoming"&&scheduled&&<Card title="Upcoming cash movements">{scheduled.length?scheduled.map((item)=><div className="record-row" key={item.id}><MoneyIcon name={item.label} kind={item.type}/>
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
function BudgetReport({rows,format,showPeriod=false}:{rows:BudgetRow[];format:(value:string)=>string;showPeriod?:boolean}) {
  return <Card title="Budget vs. actual">{rows.length?rows.map((row)=><div className="budget-row" key={row.id}><div className="row"><MoneyIcon name={row.label}/><strong className="row-label">{row.label}</strong><span>{format(row.spent)} / {format(row.allocated)}</span></div>
    <progress value={Math.max(0,Math.min(Number(row.spent),Number(row.allocated)))} max={Math.max(1,Number(row.allocated))} aria-label={row.label+" spending"}/>
    <small>{showPeriod && format(row.period_spent) + " spent in range · "}{format(row.remaining)} remaining</small></div>):<Empty text="No budgets in this range."/>}</Card>;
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
