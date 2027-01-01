"use client";

import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { API, useApi, write } from "@/lib/api";
import { cardDesigns, cardNames, type CardDesign } from "@/lib/card-designs";
import { animateCard } from "@/lib/card-motion";
import { cash } from "@/lib/format";
import type { Profile, Today } from "@/lib/types";
import { useAccounts } from "./forms";
import { CalendarDays, ChevronRight, Plus } from "./icons";
import { AppLink } from "./navigation";
import { SpendingBreakdown } from "./spending-breakdown";
import { ErrorNote, Modal, Skeleton } from "./ui";

const CardStyle = createContext<{
  design: CardDesign; editing: boolean; open: () => void;
} | null>(null);

export function CardAppearance({ profile, children }: { profile: Profile; children: ReactNode }) {
  const [draft, setDraft] = useState<CardDesign | null>(null);
  const saved = cardDesigns.includes(profile.card_design) ? profile.card_design : cardDesigns[0];
  const design = draft ?? saved;

  return <CardStyle value={{ design, editing: draft !== null, open: () => setDraft(saved) }}>
    <div className="card-backdrop" data-design={design} aria-hidden="true"/>
    {children}
    {draft && <CardPicker profile={profile} selected={draft} onChoose={setDraft} onClose={() => setDraft(null)}/>}
  </CardStyle>;
}

export function CardPreference() {
  const { design, open } = useContext(CardStyle)!;
  return <button type="button" className="card-preference" onClick={open} aria-haspopup="dialog">
    <span className="card-swatch" data-design={design} aria-hidden="true"/>
    Card background
    <span className="muted">{cardNames[design]}</span>
    <ChevronRight size={15} aria-hidden="true"/>
  </button>;
}

function CardPicker({ profile, selected, onChoose, onClose }: {
  profile: Profile; selected: CardDesign; onChoose: (design: CardDesign) => void; onClose: () => void;
}) {
  const accounts = useAccounts();
  const snapshot = useApi<Today>(API + "today/");
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (card_design: CardDesign) => write<Profile>(API + "me/", { card_design }, { method: "PATCH" }),
    onSuccess: async updated => {
      const key = ["planner", API + "me/"];
      await client.cancelQueries({ queryKey: key, exact: true });
      client.setQueryData<Profile>(key, current => current?.id === updated.id
        ? { ...current, card_design: updated.card_design } : current);
      onClose();
    },
  });

  return <Modal title="Card background" onClose={() => { if (!save.isPending) onClose(); }}>
    <BalanceCard profile={profile} accounts={accounts} safe={snapshot.data?.safe_to_spend}/>
    <fieldset className="card-picker" disabled={save.isPending}>
      <legend className="sr-only">Choose a card background</legend>
      {cardDesigns.map(design => <label key={design} title={cardNames[design]}>
        <input className="sr-only" type="radio" name="card_design" aria-label={cardNames[design]}
          value={design} checked={design === selected} onChange={() => onChoose(design)}/>
        <span className="card-swatch" data-design={design}/>
      </label>)}
    </fieldset>
    <ErrorNote error={save.error}/>
    <button className="button primary save-card-design" type="button" disabled={save.isPending}
      onClick={() => selected === profile.card_design ? onClose() : save.mutate(selected)}>
      {save.isPending ? <Skeleton shape="inline" label="Saving"/> : "Save"}
    </button>
  </Modal>;
}

function CardArtwork({ design, paused }: { design: CardDesign; paused: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current;
    if (!node || paused) return;
    return animateCard(node, design);
  }, [design, paused]);
  return <canvas ref={canvas} hidden={paused} width={720} height={360} className="card-art" aria-hidden="true"/>;
}

export function BalanceCard({ profile, accounts, safe, onAdd }: {
  profile: Profile; accounts: ReturnType<typeof useAccounts>; safe?: Today["safe_to_spend"]; onAdd?: () => void;
}) {
  const [details, setDetails] = useState(false);
  const { design, editing, open } = useContext(CardStyle)!;
  const preview = !onAdd;
  const active = accounts.data?.results.filter(account => !account.closed_on) ?? [];
  const account = active.find(account => account.id === safe?.account_id) ?? active[0];
  const available = safe && safe.account_id === account?.id ? safe : undefined;
  const format = (amount: string) => cash(amount, profile.currency, profile.privacy_mode);
  const daily = available && format(available.daily_amount);
  const balance = account && format(available?.balance ?? account.balance);

  return <>
    <section className="home-balance" data-design={design} aria-label={preview ? "Card preview" : "Account balance"}>
      <CardArtwork design={design} paused={!preview && (editing || details)}/>
      {!preview && <button type="button" className="edit-card" aria-label="Choose card background"
        aria-haspopup="dialog" onClick={open}/>}
      <header>
        <span className="home-account-name">{account?.name ?? "Account"}</span>
        {!preview && <AppLink href="/calendar" className="home-calendar" aria-label="Calendar"><CalendarDays size={19}/></AppLink>}
      </header>
      {accounts.isPending ? <Skeleton shape="balance"/> : account ? <div className="balance-figures">
        <strong aria-label={"Account balance " + balance}>{balance}</strong>
        {daily && (preview ? <span>{daily}</span> :
          <button type="button" aria-label={"View Safe to Spend breakdown, " + daily + " today"}
            onClick={() => setDetails(true)}>{daily}</button>)}
      </div> : onAdd && <button className="button light" onClick={onAdd}><Plus size={16}/> Add account</button>}
    </section>
    {details && available && <Modal title="Safe to spend today" onClose={() => setDetails(false)}>
      <SpendingBreakdown safe={available} account={account} profile={profile} onNavigate={() => setDetails(false)}/>
    </Modal>}
  </>;
}
