"use client";

import { cash, niceDay } from "@/lib/format";
import type { Account, Entry } from "@/lib/types";
import { Check, X } from "./icons";

type Detail = [label: string, value: string];
export type ReceiptContext = {
  detail?: Detail; amount?: string; account?: string;
  link?: { entries?: Entry[]; accounts?: Account[] };
};
export type Receipt = { action: string; amount?: string; details: Detail[]; height: number };

// Snapshot only display-safe values before the write can replace options or remove the record.
const fields = [
  "name", "title", "payee", "biller", "account", "target", "destination", "category",
  "project", "priority", "provider", "custom_provider", "type", "kind", "direction", "reason", "frequency", "status",
  "date", "due", "deadline", "start_time", "end_time", "start", "end", "fee",
];

export function captureReceipt(button: HTMLElement, action: string, currency: string, masked: boolean,
  height: number, context?: ReceiptContext): Receipt {
  const dialog = button.closest("dialog")!;
  const form = button.closest("form");
  const details: Detail[] = context?.detail ? [context.detail] : [];
  const link = context?.link;
  const entryId = form?.querySelector<HTMLSelectElement>('select[name="entry"]')?.value;
  const entry = link?.entries?.find(row => row.id === entryId);
  const account = context?.account ?? link?.accounts?.find(row => row.id === entry?.account)?.name;
  if (account) details.push(["Account", account]);
  if (entry) details.push(["Date", niceDay(entry.date, { year:"numeric", month:"short", day:"numeric" })]);
  const amount = entry ? Math.abs(Number(entry.amount)).toFixed(2)
    : context?.amount ?? form?.querySelector<HTMLInputElement>('input[name="amount"]')?.value;

  for (const name of fields) {
    const control = form?.querySelector<HTMLInputElement | HTMLSelectElement>(
      `select[name="${name}"],input[name="${name}"]:not([type="radio"]):not([type="hidden"]),input[name="${name}"]:checked`
    );
    if (!control?.value.trim() || control.disabled || control.type === "password") continue;
    const label = control.closest(".field")?.querySelector(":scope > span")?.textContent?.replace(" (optional)", "");
    if (!label) continue;
    let value = control.value.trim();
    if (control instanceof HTMLSelectElement) value = control.selectedOptions[0]?.label ?? "";
    else if (control.type === "radio") value = control.nextElementSibling?.textContent ?? "";
    else if (control.type === "date" || control.type === "datetime-local") {
      value = niceDay(value.slice(0,10), { year:"numeric", month:"short", day:"numeric" }) +
        (value.length > 10 ? " · " + value.slice(11,16) : "");
    } else if (name === "fee") {
      if (!Number(value)) continue;
      value = cash(value, currency, masked);
    }
    if (value) details.push([label, value]);
  }
  if (!form && !details.length) {
    const title = dialog.querySelector("h2")?.textContent;
    if (title) details.push(["Task", title]);
  }
  return { action, amount: amount ? cash(amount, currency, masked) : undefined, details, height };
}

export function SaveReceipt({ receipt, onClose, onMount }: {
  receipt: Receipt; onClose?: () => void; onMount?: (element: HTMLDivElement | null) => void;
}) {
  return <div className="save-receipt" ref={onMount} aria-hidden={!onClose} inert={!onClose}>
    <button type="button" className="icon-btn receipt-close" onClick={onClose} aria-label="Close"
      tabIndex={onClose ? 0 : -1} autoFocus={!!onClose}><X size={20}/></button>
    <div className="receipt-body">
      <div className="receipt-heading" role="status">
        <span className="receipt-check" aria-hidden="true"><Check size={30}/></span>
        <h2>Complete</h2>
        <p>{receipt.action}</p>
        {receipt.amount && <strong>{receipt.amount}</strong>}
      </div>
      {receipt.details.length > 0 && <dl>
        {receipt.details.map(([label, value], index) => <div key={index}>
          <dt>{label}</dt><dd>{value}</dd>
        </div>)}
      </dl>}
    </div>
  </div>;
}
