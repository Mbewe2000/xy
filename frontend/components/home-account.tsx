"use client";

import { createContext, useContext, useMemo, useState, type ReactNode } from "react";
import { API, url, useApi, useCollection } from "@/lib/api";
import type { Account, SafeToSpend, Today } from "@/lib/types";

const Selection = createContext<{ id: string | null; select: (id: string) => void } | null>(null);

export function HomeAccountProvider({ userId, children }: { userId: string; children: ReactNode }) {
  // Only remember the view on this device. Balances always come from the ledger.
  const key = "daybook.home-account." + userId;
  const [id, setId] = useState(() => {
    try { return typeof window === "undefined" ? null : localStorage.getItem(key); }
    catch { return null; }
  });
  const selection = useMemo(() => ({
    id,
    select(accountId: string) {
      setId(accountId);
      try { localStorage.setItem(key, accountId); } catch { /* Storage is optional. */ }
    },
  }), [id, key]);
  return <Selection value={selection}>{children}</Selection>;
}

export function useAccounts(enabled = true, refetchInterval?: number) {
  return useCollection<Account>(enabled ? API + "money/accounts/" : null, refetchInterval);
}

export function useHomeAccount() {
  const { id, select } = useContext(Selection)!;
  const accounts = useAccounts();
  const today = useApi<Today>(API + "today/");
  const summary = today.data?.safe_to_spend;
  const active = accounts.data?.results.filter(row => !row.closed_on) ?? [];
  // Wait for the API's default instead of briefly displaying the newest account.
  const selected = active.find(row => row.id === id);
  const account = selected ?? (today.isPending ? undefined :
    active.find(row => row.id === summary?.account_id) ?? active.find(row => row.subtype !== "savings") ?? active[0]);
  return { accounts, account, select, summary, loading: accounts.isPending || (!selected && today.isPending) };
}

export function useAllowance(account: Account | undefined, summary: Today["safe_to_spend"] | undefined) {
  const needsEstimate = account && account.subtype !== "savings" && account.id !== summary?.account_id;
  const estimate = useApi<SafeToSpend>(needsEstimate ? url("money/safe-to-spend/", { account_id: account.id }) : null, 60_000);
  const safe = needsEstimate ? estimate.data : summary;
  // Never pair an older estimate (or another account's allowance) with a fresh balance.
  return account && safe?.account_id === account.id && Number(safe.balance) === Number(account.balance) ? safe : undefined;
}
