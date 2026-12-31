"use client";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import type { Account, Commitment, Profile } from "@/lib/types";
import { cash, human, niceDay } from "@/lib/format";
import { SettlementForm, useRecordSettlement } from "./forms";
import { MoneyIcon } from "./money-icon";
import { ErrorNote, requestKey, Skeleton } from "./ui";

const holdTime = 900;

type PaymentProps = {
  item: Commitment;
  today: string;
  profile: Profile;
  account?: Account;
  kind?: string;
  status?: string;
  focused?: boolean;
  onDetails?: () => void;
};

export function PaymentRow({ item, profile, today, account, status, kind, focused, onDetails }: PaymentProps) {
  const [sheet, setSheet] = useState(false);
  const [phase, setPhase] = useState<"idle" | "holding" | "saving" | "done">("idle");
  const [error, setError] = useState<unknown>();
  const press = useRef<{ x: number; y: number; timer: number } | null>(null);
  const ignoreClick = useRef(false);
  const key = useRef<string | null>(null);
  const record = useRecordSettlement();
  const amount = Math.abs(Number(item.amount));
  const incoming = Number(item.amount) > 0;
  const due = item.due < today ? "overdue" : item.due === today ? "due_today" : "upcoming";
  const state = phase === "done" ? "paid" : status || due;
  const payable = !status && amount > 0 && phase !== "done";
  const canHold = payable && account && !account.closed_on && account.id === item.account_id;
  const info = [
    niceDay(item.due, { day:"numeric", month:"short", year:item.due.slice(0,4) !== today.slice(0,4) ? "numeric" : undefined }),
    item.type === "loan" ? (incoming ? "Owed to me" : "I owe") : incoming ? "Income" : null,
    account?.name ?? "Choose account",
  ].filter(Boolean).join(" · ");

  function cancel() {
    if (!press.current) return;
    clearTimeout(press.current.timer);
    press.current = null;
    setPhase("idle");
  }

  useEffect(() => {
    if (phase !== "holding") return;
    window.addEventListener("blur", cancel);
    document.addEventListener("visibilitychange", cancel);
    window.addEventListener("scroll", cancel, true);
    return () => {
      window.removeEventListener("blur", cancel);
      document.removeEventListener("visibilitychange", cancel);
      window.removeEventListener("scroll", cancel, true);
      cancel();
    };
  }, [phase, item.id, item.amount, item.account_id, today, canHold]);

  async function finish(accountId: string) {
    if (!press.current) return;
    press.current = null;
    ignoreClick.current = true;
    setPhase("saving");
    try {
      key.current ??= requestKey();
      await record(item, { account: accountId, amount: amount.toFixed(2), date: today }, key.current);
      setPhase("done");
    } catch (reason) {
      setPhase("idle");
      setError(reason);
    }
  }

  function start(event: PointerEvent<HTMLButtonElement>) {
    if (!event.isPrimary || event.button !== 0) return;
    ignoreClick.current = false;
    if (!canHold || phase !== "idle") return;
    event.currentTarget.setPointerCapture(event.pointerId);
    setError(undefined);
    setPhase("holding");
    press.current = {
      x: event.clientX, y: event.clientY,
      timer: window.setTimeout(() => void finish(account.id), holdTime),
    };
  }

  return <div className={"payment-row" + (focused ? " highlighted" : "")} data-phase={phase}>
    <button type="button" className="compact-row" aria-busy={phase === "saving"}
      title={canHold ? "Hold to record the full balance. Tap for options." : undefined}
      onPointerDown={start} onPointerUp={cancel} onPointerCancel={cancel} onLostPointerCapture={cancel}
      onContextMenu={event => event.preventDefault()}
      onPointerMove={event => {
        const origin = press.current;
        if (origin && Math.hypot(event.clientX - origin.x, event.clientY - origin.y) > 10) {
          ignoreClick.current = true;
          cancel();
        }
      }}
      onClick={event => {
        if (phase === "saving" || (ignoreClick.current && event.detail !== 0)) return;
        if (payable) setSheet(true);
        else onDetails?.();
      }}>
      <MoneyIcon name={item.label} kind={kind ?? item.type}/>
      <span className="compact-label"><strong>{item.label}</strong>
        <small>{phase === "holding" ? "Keep holding · " + account?.name : info}</small>
      </span>
      {phase === "saving" ? <Skeleton shape="inline" label="Recording payment"/> :
        <span className="compact-price">{cash(amount, profile.currency, profile.privacy_mode)}
          <i className="status-dot" data-state={state} role="img" aria-label={human(state)}/>
        </span>}
      {phase === "holding" && <span className="hold-track" style={{ animationDuration: holdTime + "ms" }}/>}
    </button>
    <ErrorNote error={error}/>
    {sheet && <SettlementForm item={item} today={today} onClose={() => setSheet(false)}
      onDetails={onDetails && (() => { setSheet(false); onDetails(); })}/>}
  </div>;
}
