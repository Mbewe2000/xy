"use client";

import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { API, write } from "@/lib/api";
import { cardDesigns, cardNames, type CardDesign } from "@/lib/card-designs";
import { animateCard } from "@/lib/card-motion";
import { cash } from "@/lib/format";
import type { Profile } from "@/lib/types";
import { useAllowance, useHomeAccount } from "./home-account";
import { BalanceNumber } from "./balance-number";
import { CalendarDays, ChevronRight, Plus } from "./icons";
import { AppLink } from "./navigation";
import { useFeedback } from "./success-feedback";
import { SpendingBreakdown } from "./spending-breakdown";
import { ErrorNote, Modal, Skeleton } from "./ui";

const CardStyle = createContext<{
  design: CardDesign; saved: CardDesign; open: () => void;
} | null>(null);

export function CardAppearance({ profile, children }: { profile: Profile; children: ReactNode }) {
  const [draft, setDraft] = useState<CardDesign | null>(null);
  const saved = cardDesigns.includes(profile.card_design) ? profile.card_design : cardDesigns[0];
  const design = draft ?? saved;

  const style = useMemo(() => ({ design, saved, open: () => setDraft(saved) }), [design, saved]);
  return <CardStyle value={style}>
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
  const client = useQueryClient();
  const { glass, notify } = useFeedback();
  const save = useMutation({
    mutationFn: (card_design: CardDesign) => write<Profile>(API + "me/", { card_design }, { method: "PATCH" }),
    onSuccess: async updated => {
      const key = ["planner", API + "me/"];
      await client.cancelQueries({ queryKey: key, exact: true });
      client.setQueryData<Profile>(key, current => current?.id === updated.id
        ? { ...current, card_design: updated.card_design } : current);
      onClose();
      if (glass) notify("Card background saved");
    },
  });

  return <Modal title="Card background" onClose={() => { if (!save.isPending) onClose(); }}>
    <BalanceCard profile={profile}/>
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
      {save.isPending && !glass ? <Skeleton shape="inline" label="Saving"/> : "Save"}
    </button>
  </Modal>;
}

function CardArtwork({ design }: { design: CardDesign }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const node = canvas.current;
    if (!node) return;
    return animateCard(node, design);
  }, [design]);
  return <canvas ref={canvas} width={720} height={360} className="card-art" aria-hidden="true"/>;
}

export function BalanceCard({ profile, onAdd }: { profile: Profile; onAdd?: () => void }) {
  const [details, setDetails] = useState(false);
  const { design: draft, saved, open } = useContext(CardStyle)!;
  const preview = !onAdd;
  const design = preview ? draft : saved;
  const { account, loading, summary } = useHomeAccount();
  const available = useAllowance(account, summary);
  const format = (amount: string) => cash(amount, profile.currency, profile.privacy_mode);
  const daily = available && format(available.daily_amount);

  return <>
    <section className="home-balance" data-design={design} aria-label={preview ? "Card preview" : "Account balance"}>
      <CardArtwork design={design}/>
      {!preview && <button type="button" className="edit-card" aria-label="Choose card background"
        aria-haspopup="dialog" onClick={open}/>}
      <header>
        <span className="home-account-name">{account?.name ?? (loading ? "" : "Account")}</span>
        {!preview && <AppLink href="/calendar" className="home-calendar" aria-label="Calendar"><CalendarDays size={19}/></AppLink>}
      </header>
      {loading || account ? <div className="balance-figures">
        <BalanceNumber amount={account?.balance} currency={profile.currency} masked={profile.privacy_mode}/>
        {daily && (preview ? <span>{daily}</span> :
          <button type="button" aria-label={"View Safe to Spend breakdown, " + daily + " today"}
            onClick={() => setDetails(true)}>{daily}</button>)}
      </div> : onAdd && <button className="button light" onClick={onAdd}><Plus size={16}/> Add account</button>}
    </section>
    {details && account && available && <Modal title="Safe to spend today" onClose={() => setDetails(false)}>
      <SpendingBreakdown safe={available} account={account} profile={profile} onNavigate={() => setDetails(false)}/>
    </Modal>}
  </>;
}
