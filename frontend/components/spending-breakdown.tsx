import { cash, niceDay } from "@/lib/format";
import type { Account, Deduction, Profile, SafeToSpend } from "@/lib/types";
import { ChevronDown, ChevronRight } from "./icons";
import { AppLink } from "./navigation";

type Format = (amount: string | number) => string;

function explanation(safe: SafeToSpend, format: Format) {
  const days = safe.days_left;
  if (Number(safe.shortfall) > 0) {
    if (Number(safe.balance) < 0) return "Your balance is below zero.";
    if (Number(safe.after_payments) < 0) return "You owe more than your current balance.";
    if (!Number(safe.committed)) return "Your savings exceed this account’s balance.";
    return `You have ${format(safe.after_payments)} left after payments, but ${format(safe.protected_savings)} is set aside for savings.`;
  }
  if (!Number(safe.available)) {
    return Number(safe.balance) ? "Your entire balance is set aside." : "There’s no money in this account.";
  }
  if (days === 1) return "Today is the last day of this cycle.";
  if (!Number(safe.daily_amount)) return `Split over ${days} days, the amount left is less than ${format(0.01)} per day.`;
  return `${format(safe.available)} ÷ ${days} days, including today.`;
}

type LineItem = { id: string; label: string; amount: string; href: string; date?: string };

function DeductionGroup({ label, amount, rows, format, onNavigate }: {
  label: string; amount: string; rows: LineItem[]; format: Format; onNavigate?: () => void;
}) {
  if (!Number(amount)) return null;
  const summary = <>
    <span>{label}{rows.length > 0 && <ChevronDown size={13}/>}</span>
    <strong>{format(-Number(amount))}</strong>
  </>;
  if (!rows.length) return <div className="spend-line">{summary}</div>;
  return <details className="spend-group">
    <summary className="spend-line">{summary}</summary>
    {rows.map(row => (
      <AppLink key={row.id} className="spend-line spend-item" href={row.href} onClick={onNavigate}>
        <span>{row.label}{row.date && <small>{row.date}</small>}</span>
        <strong>{format(row.amount)}<ChevronRight size={13}/></strong>
      </AppLink>
    ))}
  </details>;
}

function paymentItem(item: Deduction): LineItem {
  const section = item.type === "loan" ? "loans" : "bills";
  return {
    ...item,
    date: niceDay(item.due, { day: "numeric", month: "short", year: "numeric" }),
    href: `/settings/${section}?focus=${item.id}`,
  };
}

export function SpendingBreakdown({ safe, account, profile, onNavigate }: {
  safe: SafeToSpend; account: Account; profile: Profile; onNavigate?: () => void;
}) {
  const format: Format = amount => cash(amount, profile.currency, profile.privacy_mode);
  const short = Number(safe.shortfall) > 0;
  const end = niceDay(safe.end);
  const overdue = safe.deductions.filter(item => item.due < safe.date);
  const upcoming = safe.deductions.filter(item => item.due >= safe.date);
  const savings = safe.reserves.map(item => ({
    ...item,
    href: item.goal_kind === "project" ? "/tasks/savings-projects/" + item.goal_id : "/settings/goals?focus=" + item.goal_id,
  }));
  const groupProps = { format, onNavigate };

  return <div className="spend-breakdown">
    <div className="spend-estimate">
      <strong>{format(safe.daily_amount)}</strong>
      <p>{profile.privacy_mode ? "Amounts are hidden in privacy mode." : explanation(safe, format)}</p>
    </div>
    <div className="spend-line">
      <span>Balance <small>{account.name}</small></span><strong>{format(safe.balance)}</strong>
    </div>
    <DeductionGroup {...groupProps} label="Overdue" amount={safe.overdue_amount} rows={overdue.map(paymentItem)}/>
    <DeductionGroup {...groupProps} label={safe.days_left === 1 ? "Due today" : `Due ${niceDay(safe.date)} – ${end}`}
      amount={safe.upcoming_amount} rows={upcoming.map(paymentItem)}/>
    <DeductionGroup {...groupProps} label="Set aside for savings" amount={safe.protected_savings} rows={savings}/>
    <div className="spend-line spend-result" data-shortfall={short}>
      <span>{short ? "Shortfall" : "Left to spend"} through {end}</span>
      <strong>{format(short ? safe.shortfall : safe.available)}</strong>
    </div>
    {overdue.some(item => item.due < safe.start) && <p className="spend-note">Overdue includes unpaid bills and loans from earlier cycles.</p>}
    {!!Number(safe.spent_today) && <p className="spend-note">
      Your balance already includes {format(Math.abs(Number(safe.spent_today)))} in {Number(safe.spent_today) < 0 ? "net refunds" : "net spending"} today.
    </p>}
    {safe.warnings.map(warning => <p key={warning} className="notice">{warning}</p>)}
  </div>;
}
