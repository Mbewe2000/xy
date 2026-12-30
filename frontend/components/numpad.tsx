"use client";

import { Delete, Divide, Minus, Plus, X } from "./icons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { evaluate, fromNumber, hasOperation, press } from "@/lib/calculator";

const signs = [["+", "Plus", Plus], ["−", "Minus", Minus], ["×", "Multiply", X], ["÷", "Divide", Divide]] as const;
const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"];
const typed: Record<string, string> = { "-": "−", "*": "×", "/": "÷", ",": ".", Backspace: "back" };
const grouped = (part: string) => {
  const [whole, decimals] = part.split(".");
  return Number(whole).toLocaleString("en-GB") + (decimals === undefined ? "" : "." + decimals);
};

/** Amount entry with a calculator. Reports a plain decimal string, or "" while the amount isn't usable. */
export function Numpad({ value, onChange, currency, signed = false, note, children }: {
  value: string; onChange: (amount: string) => void; currency: string; signed?: boolean; note?: ReactNode; children: ReactNode;
}) {
  const [expression, setExpression] = useState(() => fromNumber(Number(value) || 0));
  const result = evaluate(expression);
  const usable = result !== null && (signed || result >= 0);
  function update(next: string) {
    setExpression(next);
    const amount = evaluate(next);
    onChange(amount !== null && !/[+−×÷]$/.test(next) && (signed || amount >= 0) ? amount.toFixed(2) : "");
  }
  const enter = useRef<(key: string) => void>(() => {});
  useEffect(() => { enter.current = (key) => update(press(expression, key, signed)); });
  useEffect(() => {
    function type(event: KeyboardEvent) {
      if (document.querySelector('dialog.saved-screen, .select-trigger[aria-expanded="true"]')) return;
      if (event.ctrlKey || event.metaKey || event.altKey || (event.target as Element).closest?.("input,textarea,[role=combobox]")) return;
      const key = typed[event.key] ?? event.key;
      if (!keys.includes(key) && !signs.some(([sign]) => sign === key)) return;
      event.preventDefault();
      enter.current(key);
    }
    addEventListener("keydown", type);
    return () => removeEventListener("keydown", type);
  }, []);
  const parts = expression.match(/^−|[\d.]+|[+−×÷]/g) ?? [];
  const size = expression.length < 8 ? 40 : expression.length < 12 ? 30 : expression.length < 18 ? 23 : 19;
  return <div className="numpad">
    <div className="numpad-display">
      <output className={"numpad-amount" + (expression ? "" : " blank")} style={{ fontSize: size }} aria-label="Amount">
        <span>{currency === "ZMW" ? "K" : currency}</span> {parts.length ? parts.map((part, index) =>
          /\d/.test(part) ? <span key={index}>{grouped(part)}</span> : <i key={index} className={index ? "" : "sign"}>{part}</i>) : "0.00"}
      </output>
      {hasOperation(expression) ? <button type="button" className="numpad-result" disabled={!usable} onClick={() => update(fromNumber(result!))}>
        {usable ? "= " + result!.toLocaleString("en-GB", { minimumFractionDigits: 2 }) : "Check this amount"}</button> : <div className="numpad-note">{note}</div>}
    </div>
    <div className="entry-fields">{children}</div>
    <div className="numpad-signs">{signs.map(([sign, label, Icon]) =>
      <button type="button" key={sign} aria-label={label} onClick={() => update(press(expression, sign, signed))}><Icon size={17} /></button>)}</div>
    <div className="numpad-keys">{keys.map((key) => <button type="button" key={key} aria-label={key === "back" ? "Delete last digit" : key === "." ? "Decimal point" : undefined}
      onClick={() => update(press(expression, key, signed))}>{key === "back" ? <Delete size={22} /> : key}</button>)}</div>
  </div>;
}
