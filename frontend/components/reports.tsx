"use client";

import { ArrowUpRight, CalendarRange, Coins, ListTodo, Wallet } from "lucide-react";
import { type CSSProperties, type MouseEvent, useState } from "react";
import { API, type Page, url, useApi, useRefresh, write } from "@/lib/api";
import { AppLink } from "@/lib/navigation";
import { cash, niceDay, shiftDay } from "@/lib/format";
import type { CashFlow, Commitment, Profile, Task } from "@/lib/types";
import { SpendingChart } from "./dashboard";
import { Card, Empty, ErrorNote, Field, Form, Select, Spinner } from "./ui";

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

export function Reports({profile,today}:{profile:Profile;today:string}) {
  const [view,setView] = useState<ChartView>("expenses");
  const from = today.slice(0,8) + "01";
  const next = new Date(from + "T12:00:00Z");
  next.setUTCMonth(next.getUTCMonth() + 1);
  const end = shiftDay(next.toISOString().slice(0,10), -1);
  const flow = useApi<CashFlow>(url("reports/cash-flow/", { from, to:today }));
  const budgets = useApi<{series:BudgetRow[]}>(url("reports/budget-actual/", { from, to:end }));
  const upcoming = useApi<{items:Commitment[]}>(url("reports/upcoming/", { from:today, to:end }));
  const savings = useApi<{series:GoalRow[]}>(url("reports/savings/", { from, to:end }));
  const format = (value:string|number) => cash(value,profile.currency,profile.privacy_mode);
  const budgetRows = budgets.data?.series;
  const upcomingRows = upcoming.data?.items.filter(row=>row.due>=from && row.due<=end);
  const savingsRows = savings.data?.series;

  return <>
    <div className="section-label"><h2>{niceDay(from,{month:"long",year:"numeric"})}</h2>
      <AppLink href="/settings?tab=reports" className="inline-link">Detailed reports <ArrowUpRight size={15}/></AppLink></div>
    <Card title="Cash flow" className="month-report" aside={<span className="muted">Month to date</span>}>
      <div className="cash-flow-filters" role="group" aria-label="Cash flow view">
        {views.map(([value,label])=><button type="button" key={value} aria-pressed={view===value} onClick={()=>setView(value)}>{label}</button>)}
      </div>
      <ErrorNote error={flow.error}/>{flow.isPending ? <Spinner/> : flow.data && <MonthlyCashFlow key={view} flow={flow.data} view={view} format={format}/>}
    </Card>
    <Card title="Plans this month" className="stacked">
      <ErrorNote error={budgets.error ?? upcoming.error ?? savings.error}/>
      <div className="month-details">
        <div><Coins size={18}/><span>Budget remaining</span><strong>{budgetRows ? format(budgetRows.reduce((sum,row)=>sum+Number(row.remaining),0)) : "—"}</strong>
          <small>{budgetRows ? budgetRows.length+" active budgets" : "Monthly budgets"}</small></div>
        <div><CalendarRange size={18}/><span>Upcoming payments</span><strong>{upcomingRows ? format(upcomingRows.reduce((sum,row)=>sum+Math.max(0,-Number(row.amount)),0)) : "—"}</strong>
          <small>{upcomingRows ? upcomingRows.filter(row=>Number(row.amount)<0).length+" due this month" : "Remaining this month"}</small></div>
        <div><Wallet size={18}/><span>Set aside</span><strong>{savingsRows ? format(savingsRows.reduce((sum,row)=>sum+Number(row.funded),0)) : "—"}</strong>
          <small>{savingsRows ? savingsRows.length+" savings plans" : "Savings plans"}</small></div>
      </div>
    </Card>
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
        <small>{current && total ? Math.round(Math.abs(current.amount)/total*100)+"% of "+summary.share : total ? "Select a category to explore" : "No activity this month"}</small></div>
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
  return <><h2 className="section-title">Detailed reports</h2>
    <div className="tabs" role="group" aria-label="Reports">{tabs.map(([key,label])=><button key={key} aria-pressed={key===tab} onClick={()=>setTab(key)}>{label}</button>)}</div>
    <div className="toolbar filters">
      {tab==="review"?<Select options={[{value:"weekly",label:"Weekly review"},{value:"monthly",label:"Monthly review"}]} value={period} onChange={setPeriod}/>:
        <><Field label="From"><input type="date" value={from} max={to||undefined} onChange={(e)=>setFrom(e.target.value)}/></Field>
          <Field label="To"><input type="date" value={to} min={from||undefined} onChange={(e)=>setTo(e.target.value)}/></Field></>}
    </div>
    <ErrorNote error={current?.error}/>{invalid&&tab!=="review"?<Empty text="Choose a valid date range."/>:current?.isPending?<Spinner/>:null}
    {tab==="cash-flow"&&flow.data&&<><div className="tile-grid">
      {([["Earned income",flow.data.totals.earned_income],["Expenses",flow.data.totals.expenses],["Net cash flow",flow.data.totals.net_change]]).map(([label,value])=><Card key={label} title={label} aside={<span className="tile-icon small tint-0"><Coins size={18}/></span>}><p className="metric">{formatter(value)}</p></Card>)}
    </div><Card title="Daily expenses" className="stacked"><SpendingChart days={flow.data.series.length?flow.data.series.slice(-10).map((row)=>row.date):Array.from({length:7},(_,i)=>shiftDay(to,i-6))}
      values={Object.fromEntries(flow.data.series.map((row)=>[row.date,Number(row.expenses)]))} formatter={formatter}/></Card>
      <Card title="Cash flow details" className="stacked">{[["Refunds",flow.data.totals.refunds],["Loan movements",flow.data.totals.loan_movements],["Adjustments",flow.data.totals.adjustments]].map(([label,value])=><div className="detail-line" key={label}><span>{label}</span><strong>{formatter(value)}</strong></div>)}</Card></>}
    {tab==="budget-actual"&&budgets.data&&<BudgetReport rows={budgets.data.series} format={formatter}/>}
    {tab==="savings"&&savings.data&&<Card title="Savings progress">{savings.data.series.length?savings.data.series.map((goal)=><div className="budget-row" key={goal.id}><div className="row between"><strong>{goal.label}</strong><span>{formatter(goal.funded)} / {formatter(goal.target)}</span></div>
      <progress value={Math.min(Number(goal.target),Number(goal.funded))} max={Math.max(1,Number(goal.target))} aria-label={goal.label+" funded"}/><small>{formatter(goal.per_month)} per month to target</small></div>):<Empty text="No savings goals yet."/>}</Card>}
    {tab==="upcoming"&&upcoming.data&&<Card title="Upcoming cash movements">{upcoming.data.items.length?upcoming.data.items.map((item)=><div className="record-row" key={item.id}><span className="tile-icon small tint-1"><CalendarRange size={17}/></span>
      <div className="row-label"><strong>{item.label}</strong><small>{niceDay(item.due)}</small></div><strong>{formatter(item.amount)}</strong></div>):<Empty text="Nothing scheduled in this range."/>}</Card>}
    {tab==="tasks"&&tasks.data&&<TaskReport rows={tasks.data}/>}
    {tab==="review"&&review.data&&<><Card title={niceDay(review.data.from)+"–"+niceDay(review.data.to)}>
      {[["Earned income",review.data.cash_flow.totals.earned_income],["Expenses",review.data.cash_flow.totals.expenses],
        ["Net cash flow",review.data.cash_flow.totals.net_change]].map(([label,value])=><div key={label} className="detail-line"><span>{label}</span><strong>{formatter(value)}</strong></div>)}
      {!Array.isArray(review.data.savings) && review.data.savings.series.map(goal=><div className="detail-line" key={goal.id}><span>{goal.label}</span><strong>{formatter(goal.funded)} / {formatter(goal.target)}</strong></div>)}
    </Card><div className="detail-grid stacked"><BudgetReport rows={review.data.budgets.series} format={formatter}/><TaskReport rows={review.data.tasks}/></div>
      <Card className="stacked" title="Next week’s priorities" aside={<span className="tile-icon small tint-0"><ArrowUpRight size={17}/></span>}><ReviewPriorities key={review.data.to} date={shiftDay(review.data.to,1)} selected={review.data.next_priorities}/></Card></>}
  </>;
}
function BudgetReport({rows,format}:{rows:BudgetRow[];format:(value:string)=>string}) {
  return <Card title="Budget vs. actual">{rows.length?rows.map((row)=><div className="budget-row" key={row.id}><div className="row between"><strong>{row.label}</strong><span>{format(row.spent)} / {format(row.allocated)}</span></div>
    <progress value={Math.max(0,Math.min(Number(row.spent),Number(row.allocated)))} max={Number(row.allocated)} aria-label={row.label+" spending"}/><small>{format(row.remaining)} remaining</small></div>):<Empty text="No budgets in this range."/>}</Card>;
}
function TaskReport({rows}:{rows:TaskRows}) {
  return <Card title="Task review" aside={<span className="tile-icon small tint-2"><ListTodo size={17}/></span>}>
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
    {(tasks.data?.results??[]).filter((task)=>!task.completed_at).slice(0,20).map((task)=><label key={task.id} className="check-field"><input type="checkbox" checked={ids.includes(task.id)} disabled={ids.length>=3&&!ids.includes(task.id)}
      onChange={(event)=>setIds(event.target.checked?[...ids,task.id]:ids.filter((id)=>id!==task.id))}/>{task.title}</label>)}
  </Form>;
}
