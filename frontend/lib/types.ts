import type { CardDesign } from "./card-designs";

export interface Profile {
  id: string; username: string; email: string; first_name: string; last_name: string; timezone: string;
  currency: string; cycle_start: number; week_start: number; privacy_mode: boolean;
  theme: "normal" | "glass" | "system" | "light" | "dark";
  card_design: CardDesign;
  reminders_enabled: boolean;
}
export interface RecordId { id: string; }
export interface Account extends RecordId {
  name: string; type: string; opening_date: string; opening_balance: string; balance: string;
  closed_on: string | null; provider: string | null; provider_key?: string | null; custom_provider: string; subtype: string;
}
export interface Category extends RecordId { name: string; parent: string | null }
export interface Entry extends RecordId {
  account: string; date: string; amount: string; kind: string; category: string | null; payee: string; reconciliation_reason: string;
  voided_at: string | null; transfer_id: string | null; refund_of: string | null;
}
export interface Commitment extends RecordId { type: "loan" | "occurrence"; label: string; account_id: string | null; due: string; amount: string }
export interface CalendarItem extends RecordId {
  type: "loan" | "occurrence" | "event" | "project" | "task"; label: string; due: string;
  amount?: string; account_id?: string | null; original_due?: string; project_id?: string; completed_at?: string | null; starts_at?: string;
}
export interface Deduction extends RecordId { type: "loan" | "occurrence"; label: string; due: string; amount: string; }
export interface SafeToSpend {
  account_id: string; date: string; start: string; end: string; days_left: number; balance: string; committed: string;
  overdue_amount: string; upcoming_amount: string; after_payments: string;
  available: string; daily_amount: string; shortfall: string; protected_savings: string; spent_today: string;
  deductions: Deduction[]; reserves: { id: string; goal_id: string; goal_kind: string; label: string; amount: string }[]; warnings: string[];
}
export interface Today {
  date: string; timezone: string; tasks: CalendarItem[]; priorities: string[];
  commitments: Commitment[]; safe_to_spend: SafeToSpend | null;
}
export interface Task extends RecordId {
  title: string; due: string | null; priority: number; position: number; project_id: string | null;
  completed_at: string | null; parent: string | null; frequency: string; interval: number; repeat_until: string | null;
}
export interface Project extends RecordId {
  title: string; description: string; deadline: string | null; status: "active" | "completed" | "archived";
  tasks_total: number; tasks_completed: number; next_due: string | null;
}
export interface PlannerEvent extends RecordId { title: string; starts_at: string; ends_at: string; }
export interface Schedule extends RecordId {
  name: string; kind: string; biller_category: string; account: string | null; category: string | null;
  amount: string; frequency: string; interval: number; starts_on: string; ends_on: string | null;
  estimate: boolean; reminder_days: number | null; review_days: number | null; monthly_cost: string | null;
}
export interface Occurrence extends RecordId {
  last_payment_account?: string | null;
  schedule: string; name: string; account: string | null; original_due: string; due: string; amount: string;
  kind: string; status: string; remaining: string; payment_status: string;
}
export interface Loan extends RecordId {
  counterparty: string; direction: "i_owe" | "owed_to_me"; due: string; account: string; principal: string;
  status: string; remaining: string; amount_settled: string;
}
export interface Forecast {
  posted_balance: string; first_shortfall: string | null; next_payday: { due: string; amount: string; label: string } | null;
  timeline: { date: string; projected: string; items: Commitment[] }[];
}
export interface Budget extends RecordId {
  category: string; limit: string; start: string; end: string; rollover: boolean; alert_percent: number;
  summary: { spent: string; allocated: string; remaining: string; alert: string | null; rollover: string };
}
export interface GoalProgress {
  funded: string; remaining: string; per_month: string;
  spent?: string; items_total?: number; items_purchased?: number;
}
export interface Goal extends RecordId {
  name: string; emoji: string; kind: string; target: string; due: string | null; progress: GoalProgress;
}
export interface PurchaseItem extends RecordId {
  goal: string; name: string; price: string; entry: string | null; purchased: boolean; paid: string | null;
}
export interface CashTotals { earned_income: string; expenses: string; refunds: string; loan_movements: string; adjustments: string; net_change: string; }
export interface CashFlowCategory { id: string | null; label: string; amount: string }
export interface CashFlow {
  totals: CashTotals;
  series: (CashTotals & { date: string })[];
  categories: { expenses: CashFlowCategory[]; income: CashFlowCategory[] };
}
export interface Provider extends RecordId { key: string; name: string; type: string; aliases: string; }
export interface Allocation extends RecordId {
  goal: string; account: string; destination: string | null; amount: string;
  created_at: string; released_at: string | null; transfer_id: string | null;
}
export interface Receipt extends RecordId { entry: string; filename: string; created_at: string; }
export interface ImportBatch extends RecordId {
  account: string; committed_at: string | null; undone_at: string | null;
  data: { rows: {row: number; date: string; amount: string; payee: string; duplicate: boolean}[]; errors: {row: number; error: string}[] };
}
