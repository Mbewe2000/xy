import { QuickForm, type QuickKind } from "./forms";
import {
  ArrowDownRight, ArrowLeftRight, ArrowUpRight, Ellipsis, Folder,
  Landmark, Loan, Receipt, SavingsGoal, Wallet,
} from "./icons";
import { useFeedback } from "./success-feedback";
import { Modal } from "./ui";

export type QuickAction = QuickKind | "more";
type ActionProps = { onSelect: (action: QuickAction) => void };

const shortcuts = [
  { kind: "income", label: "Income", icon: ArrowUpRight },
  { kind: "expense", label: "Expense", icon: ArrowDownRight },
  { kind: "transfer", label: "Transfer", icon: ArrowLeftRight },
  { kind: "more", label: "More", icon: Ellipsis },
] as const;

const moreActions = [
  { kind: "bill", label: "Bill or subscription", icon: Receipt },
  { kind: "loan", label: "Loan", icon: Loan },
  { kind: "goal", label: "Savings goal", icon: SavingsGoal },
  { kind: "budget", label: "Budget", icon: Wallet },
  { kind: "account", label: "Account", icon: Landmark },
  { kind: "project", label: "Project", icon: Folder },
] as const;

export function HomeShortcuts({ onSelect }: ActionProps) {
  return <div className="home-shortcuts" role="group" aria-label="Quick actions">
    {shortcuts.map(({ kind, label, icon: Icon }) => (
      <button key={kind} type="button" aria-haspopup="dialog" onClick={() => onSelect(kind)}>
        <span className="shortcut-icon" data-glass="lens"><Icon size={20}/></span>
        {label}
      </button>
    ))}
  </div>;
}

export function QuickActionSheet({ action, today, onSelect, onClose }: ActionProps & {
  action: QuickAction;
  today: string;
  onClose: () => void;
}) {
  const { notify, glass } = useFeedback();
  if (action !== "more") {
    return <QuickForm kind={action} today={today} onClose={onClose} onSaved={() => { onClose(); if (!glass) notify("Saved to Daybook"); }}/>;
  }

  return <Modal title="More" onClose={onClose}>
    <ul className="more-actions">
      {moreActions.map(({ kind, label, icon: Icon }) => (
        <li key={kind}>
          <button type="button" onClick={() => onSelect(kind)}><Icon size={19}/>{label}</button>
        </li>
      ))}
    </ul>
  </Modal>;
}
