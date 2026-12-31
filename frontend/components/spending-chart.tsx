import { monthRange, niceDay, shiftDay } from "@/lib/format";
import type { CashFlow } from "@/lib/types";
import { Card } from "./ui";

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
