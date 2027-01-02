"use client";

import { Delete } from "./icons";
import { type ReactNode, useEffect, useRef, useState } from "react";
import { press } from "@/lib/calculator";

const keys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "back"];
const typed: Record<string, string> = { ",": ".", Backspace: "back" };
const grouped = (part: string) => {
  const [whole, decimals] = part.split(".");
  return Number(whole).toLocaleString("en-GB") + (decimals === undefined ? "" : "." + decimals);
};

export function Numpad({ value, onChange, currency, note, children }: {
  value: string; onChange: (amount: string) => void; currency: string; note?: ReactNode; children: ReactNode;
}) {
  const [digits, setDigits] = useState(value);
  function update(key: string) {
    const next = press(digits, key);
    setDigits(next);
    onChange(next ? Number(next).toFixed(2) : "");
  }
  const enter = useRef(update);
  useEffect(() => { enter.current = update; });
  useEffect(() => {
    function type(event: KeyboardEvent) {
      if (document.querySelector('dialog.saved-screen, dialog > .save-wave, .select-trigger[aria-expanded="true"]')) return;
      if (event.ctrlKey || event.metaKey || event.altKey || (event.target as Element).closest?.("input,textarea,[role=combobox]")) return;
      const key = typed[event.key] ?? event.key;
      if (!keys.includes(key)) return;
      event.preventDefault();
      enter.current(key);
    }
    addEventListener("keydown", type);
    return () => removeEventListener("keydown", type);
  }, []);
  const size = digits.length < 8 ? 40 : digits.length < 12 ? 30 : 23;
  return <div className="numpad">
    <div className="numpad-display">
      <output className={"numpad-amount" + (digits ? "" : " blank")} style={{ fontSize: size }} aria-label="Amount">
        <span>{currency === "ZMW" ? "K" : currency}</span> {digits ? grouped(digits) : "0.00"}
      </output>
      <div className="numpad-note">{note}</div>
    </div>
    <div className="entry-fields">{children}</div>
    <div className="numpad-keys">{keys.map((key) => <button type="button" key={key} aria-label={key === "back" ? "Delete last digit" : key === "." ? "Decimal point" : undefined}
      onClick={() => update(key)}>{key === "back" ? <Delete size={22} /> : key}</button>)}</div>
  </div>;
}
