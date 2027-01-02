"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { cash } from "@/lib/format";

const scramble = (value: string, locked: number) => {
  let index = 0;
  return value.replace(/\d/g, digit => index++ < locked ? digit : String(Math.floor(Math.random() * 10)));
};

export function BalanceNumber({ amount, currency, masked }: {
  amount?: string; currency: string; masked: boolean;
}) {
  const value = amount === undefined ? undefined : cash(amount, currency, masked);
  const [frame, setFrame] = useState<string>();
  const settled = useRef<string | undefined>(undefined);
  useLayoutEffect(() => {
    // React reactivates layout effects when users return from another tab.
    if (value && settled.current === value) return;
    settled.current = undefined;
    const motion = matchMedia("(prefers-reduced-motion: reduce)");
    const template = value ?? cash(0, currency).replace("0.00", "00,000.00");
    const digits = template.replace(/\D/g, "").length;
    const start = performance.now();
    let timer: number;
    function tick() {
      if (masked || motion.matches || document.hidden) {
        setFrame(undefined);
        return;
      }
      const progress = value ? Math.min(1, (performance.now() - start) / 470) : 0;
      if (progress === 1) {
        settled.current = value;
        setFrame(undefined);
        return;
      }
      setFrame(scramble(template, Math.floor(digits * progress)));
      timer = window.setTimeout(tick, 55);
    }
    function sync() {
      clearTimeout(timer);
      tick();
    }
    sync();
    document.addEventListener("visibilitychange", sync);
    motion.addEventListener("change", sync);
    return () => {
      clearTimeout(timer);
      document.removeEventListener("visibilitychange", sync);
      motion.removeEventListener("change", sync);
    };
  }, [value, currency, masked]);

  const display = masked ? "••••••" : frame ?? value ?? "••,•••.••";
  return <strong className="balance-number" aria-label={value ? "Account balance " + value : "Loading balance"}>
    <bdi aria-hidden="true">{display}</bdi>
  </strong>;
}
