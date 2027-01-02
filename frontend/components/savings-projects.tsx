"use client";

import { ChevronLeft, Pencil, Plus, Trash } from "./icons";
import { useState } from "react";
import { API, type Page, url, useApi, useCollection, useRefresh, write } from "@/lib/api";
import { AppLink } from "./navigation";
import { navigate } from "@/lib/navigation";
import { cash, niceDay } from "@/lib/format";
import type { Allocation, Entry, Goal, Profile, PurchaseItem } from "@/lib/types";
import { AccountField, accountChoices, Amount, DateField, useAccounts } from "./forms";
import { MoneyIcon } from "./money-icon";
import { GoalEmoji, GoalEmojiPicker } from "./goal-emoji";
import { Action, Card, ConfirmDelete, Empty, ErrorNote, Field, Form, Heading, Modal, nullable, Pager, Select, Skeleton, str } from "./ui";

const goalsPath = "money/goals/";
const itemsPath = "money/purchase-items/";

export function SavingsProjects({ profile, today, id }: { profile: Profile; today: string; id?: string }) {
  return id ? <SavingsProject key={id} id={id} profile={profile} today={today} /> : <SavingsProjectList profile={profile} />;
}

function SavingsProjectList({ profile }: { profile: Profile }) {
  const [page,setPage] = useState(1);
  const projects = useApi<Page<Goal>>(url(goalsPath, { kind: "project", page:String(page) }));
  return <>
    <ErrorNote error={projects.error}/>
    {projects.isPending ? <Skeleton shape="list"/> : !projects.data?.results.length ? <Card><Empty text="No savings projects yet."/></Card> :
      <div className="project-deck">{projects.data.results.map(goal => <AppLink className="project-summary" key={goal.id} href={"/tasks/savings-projects/" + goal.id}>
        <GoalEmoji emoji={goal.emoji}/>
        <span className="compact-label"><strong>{goal.name}</strong>
          <small>{goal.progress.items_purchased ?? 0} of {goal.progress.items_total ?? 0} purchased</small></span>
        <span className="compact-price">{cash(goal.target, profile.currency, profile.privacy_mode)}</span>
        <progress max={goal.progress.items_total || 1} value={goal.progress.items_purchased ?? 0} aria-label="Shopping progress"/>
      </AppLink>)}</div>}
    <Pager data={projects.data} page={page} setPage={setPage}/>
  </>;
}

function SavingsProject({ id, profile, today }: { id: string; profile: Profile; today: string }) {
  const goal = useApi<Goal>(API + goalsPath + id + "/");
  const [page,setPage] = useState(1);
  const items = useApi<Page<PurchaseItem>>(url(itemsPath, { goal: id, page:String(page) }));
  const refresh = useRefresh();
  const [action, setAction] = useState<"add" | "edit" | "delete" | "fund" | null>(null);
  const [selected, setSelected] = useState<{item: PurchaseItem; mode:"purchase"|"undo"|"edit"|"delete"}>();
  const current = goal.data;
  const fmt = (amount: string | number) => cash(amount, profile.currency, profile.privacy_mode);
  const close = () => setSelected(undefined);

  return <>
    <AppLink href="/tasks/savings-projects" className="inline-link"><ChevronLeft size={16}/>All savings projects</AppLink>
    <ErrorNote error={goal.error ?? items.error}/>
    {goal.isPending ? <Skeleton/> : current && <>
      <Heading title={current.name} description={current.due ? "Target date " + niceDay(current.due) : undefined}>
        <div className="toolbar wrap"><button className="button secondary" onClick={() => setAction("edit")}>Edit project</button>
          <button className="button primary" onClick={() => setAction("add")}><Plus size={17}/>Add item</button></div>
      </Heading>
      <div className="sheet"><div className="tile-grid stat-grid">
        <Card title="Planned total"><p className="metric">{fmt(current.target)}</p></Card>
        <Card title="Purchased"><p className="metric">{fmt(current.progress.spent ?? 0)}</p><small>{current.progress.items_purchased ?? 0} of {current.progress.items_total ?? 0} items</small></Card>
        <Card title="Set aside"><p className="metric">{fmt(current.progress.funded)}</p>
          <button className="text-button" onClick={() => setAction("fund")}>Manage funds</button></Card>
      </div>
      <Card title="Shopping list" className="stacked">
        {items.isPending ? <Skeleton/> : !items.data?.results.length ? <Empty text="Add an item and its estimated price."/> :
          items.data.results.map(item => <div className="record-row" key={item.id}>
            <button type="button" className="check-control" role="switch" aria-checked={item.purchased}
              aria-label={(item.purchased?"Undo purchase for ":"Record purchase for ")+item.name}
              onClick={() => setSelected({item,mode:item.purchased?"undo":"purchase"})}><span className="toggle-track" aria-hidden="true"/></button>
            <div className="row-label"><strong>{item.name}</strong>{item.entry && item.purchased ?
              <AppLink className="inline-link" href={"/reports/transactions?focus="+item.entry}>View transaction</AppLink> : <small>Planned item</small>}</div>
            <strong className="line-amount">{fmt(item.paid ?? item.price)}</strong>
            <button className="icon-btn" aria-label={"Edit "+item.name} onClick={() => setSelected({item,mode:"edit"})}><Pencil size={16}/></button>
            <button className="icon-btn" aria-label={"Delete "+item.name} onClick={() => setSelected({item,mode:"delete"})}><Trash size={16}/></button>
          </div>)}
        <Pager data={items.data} page={page} setPage={setPage}/>
      </Card></div>
      {action==="add" && <ItemForm goal={id} onClose={()=>setAction(null)}/>}
      {action==="edit" && <Modal title="Edit savings project" onClose={()=>setAction(null)}>
        <Form confirmation="Project saved" run={async(data)=>{await write(API+goalsPath+id+"/",{name:str(data,"name"),emoji:str(data,"emoji"),due:nullable(data,"due")},{method:"PATCH"});refresh();}} onSuccess={()=>setAction(null)}>
          <Field label="Project name" wide><input name="name" defaultValue={current.name} required maxLength={120}/></Field>
          <GoalEmojiPicker value={current.emoji}/>
          <DateField name="due" label="Target date" defaultValue={current.due ?? undefined} required={false}/>
        </Form>
        <button className="button danger" onClick={()=>setAction("delete")}>Delete savings project</button>
      </Modal>}
      {action==="delete" && <ConfirmDelete title="Delete savings project?" description="The checklist and its reservations will be removed. Posted transactions stay in your ledger."
        onClose={()=>setAction(null)} run={async()=>{await write(API+goalsPath+id+"/",undefined,{method:"DELETE"});refresh();navigate("/tasks/savings-projects", true);}}/>}
      {action==="fund" && <Funding goal={current} profile={profile} onClose={()=>setAction(null)}/>}
      {selected?.mode==="edit" && <ItemForm goal={id} item={selected.item} onClose={close}/>}
      {selected?.mode==="purchase" && <PurchaseForm item={selected.item} profile={profile} today={today} onClose={close}/>}
      {selected?.mode==="undo" && <Modal title={"Undo purchase for " + selected.item.name + "?"} onClose={close}>
        <p className="form-intro muted">An expense created here will be reversed. An existing expense will be unlinked.</p>
        <Action className="button danger" run={async()=>{await write(API+itemsPath+selected.item.id+"/undo-purchase/");refresh();close();}}>Undo purchase</Action>
      </Modal>}
      {selected?.mode==="delete" && <ConfirmDelete title={"Delete "+selected.item.name+"?"} description="A posted purchase stays in your transaction history."
        onClose={close} run={async()=>{await write(API+itemsPath+selected.item.id+"/",undefined,{method:"DELETE"});refresh();}}/>}
    </>}
  </>;
}

function ItemForm({goal,item,onClose}:{goal:string;item?:PurchaseItem;onClose:()=>void}) {
  const refresh = useRefresh();
  return <Modal title={item ? "Edit item" : "Add an item"} onClose={onClose}>
    <Form confirmation="Item saved" run={async(data)=>{
      const payload = { name:str(data,"name"), price:str(data,"amount") };
      await write(API+itemsPath+(item?item.id+"/":""),item?payload:{...payload,goal},{ method:item?"PATCH":"POST" });
      refresh();
    }} onSuccess={onClose}>
      <Field label="Item name" wide><input name="name" defaultValue={item?.name} maxLength={120} required/></Field>
      <Amount label="Planned price" defaultValue={item?.price}/>
    </Form>
  </Modal>;
}

function PurchaseForm({item,profile,today,onClose}:{item:PurchaseItem;profile:Profile;today:string;onClose:()=>void}) {
  const accounts = useAccounts();
  const [existing,setExisting] = useState(false);
  const expenses = useCollection<Entry>(existing ? url("money/transactions/",{kind:"expense",unlinked:"true"}) : null);
  const refresh = useRefresh();
  return <Modal title={"Record purchase · "+item.name} onClose={onClose}>
    <label className="check-field"><input type="checkbox" role="switch" checked={existing} onChange={event=>setExisting(event.target.checked)}/>Link an existing expense</label>
    <ErrorNote error={expenses.error ?? accounts.error}/>
    <Form confirmation="Purchase recorded"
      receipt={{detail:["Item",item.name], link:existing ? { entries:expenses.data?.results, accounts:accounts.data?.results } : undefined}}
      submit={existing?"Link expense":"Record purchase"} run={async(data,key)=>{
      const payload = existing ? { entry:str(data,"entry") } : {
        account:str(data,"account"),date:str(data,"date"),amount:str(data,"amount"),
      };
      await write(API+itemsPath+item.id+"/purchase/",payload,{key});refresh();
    }} onSuccess={onClose}>
      {existing ? <Field label="Existing expense" wide>
        <Select required name="entry" placeholder="Choose an expense" options={(expenses.data?.results??[]).map(entry=>({
          icon:<MoneyIcon name={entry.payee} kind={entry.kind}/>,
          value:entry.id,label:(entry.payee||"Expense")+" · "+cash(-Number(entry.amount),profile.currency,profile.privacy_mode)+" · "+niceDay(entry.date),
        }))}/>
      </Field> : <>
        <AccountField accounts={accountChoices(accounts.data?.results)}/><Amount label="Paid amount" defaultValue={item.price}/>
        <DateField defaultValue={today}/><p className="form-intro muted">Reported under Saving projects.</p>
      </>}
    </Form>
  </Modal>;
}

function Funding({goal,profile,onClose}:{goal:Goal;profile:Profile;onClose:()=>void}) {
  const accounts = useAccounts();
  const [remove,setRemove] = useState<Allocation>();
  const [page,setPage] = useState(1);
  const allocations = useApi<Page<Allocation>>(url("money/allocations/",{goal:goal.id,page:String(page)}));
  const refresh = useRefresh();
  const accountName = (id:string) => accounts.data?.results.find(account=>account.id===id)?.name ?? "Account";
  return <Modal title={"Funds for "+goal.name} onClose={onClose}>
    <Form confirmation="Savings recorded" receipt={{detail:["Goal",goal.name]}} submit="Set aside" run={async(data,key)=>{await write(API+"money/allocations/",{goal:goal.id,account:str(data,"account"),amount:str(data,"amount")},{key});refresh();}}>
      <AccountField accounts={accountChoices(accounts.data?.results)}/><Amount/>
    </Form><ErrorNote error={allocations.error}/>
    <h3 className="subheading">Funding history</h3>
    {(allocations.data?.results??[]).map(row=><div className="detail-line" key={row.id}>
      <span>{cash(row.amount,profile.currency,profile.privacy_mode)}<small>{niceDay(row.created_at.slice(0,10))} · {accountName(row.account)}
        {row.destination?" → "+accountName(row.destination):""}{row.released_at?" · Released":""}</small></span>
      <button className="button secondary" onClick={()=>setRemove(row)}>Remove</button>
    </div>)}
    <Pager data={allocations.data} page={page} setPage={setPage}/>
    {remove && <ConfirmDelete title="Remove this allocation?" description="This removes the savings allocation. A posted transfer stays in your ledger." onClose={()=>setRemove(undefined)}
      run={async()=>{await write(API+"money/allocations/"+remove.id+"/",undefined,{method:"DELETE"});refresh();}}/>}
  </Modal>;
}
