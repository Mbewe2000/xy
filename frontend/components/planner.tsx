"use client";

import { CalendarDays, Check, ChevronLeft, ChevronRight, Circle, CircleCheckBig, Flag, FolderKanban, Plus } from "lucide-react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { useState } from "react";
import { API, type Page, url, useApi, useRefresh, write } from "@/lib/api";
import { cash, dueLabel, human, niceDay, shiftDay } from "@/lib/format";
import type { CalendarItem, Goal, PlannerEvent, Profile, Project, Task, Today } from "@/lib/types";
import { DateField, QuickForm, type QuickKind, SettlementForm } from "./forms";
import { SavingsProjects } from "./savings-projects";
import { Action, Card, Empty, ErrorNote, Field, Form, Heading, Modal, nullable, Pager, Select, Spinner, Status, str } from "./ui";

const priorities = ["None","Low","Normal","High"].map((label,index)=>({value:String(index),label}));
type Props = { profile: Profile; today: string; page: string; section?: string; selected?: string; open: (kind: QuickKind) => void };

export function Planner({ profile, today, page, section, selected, open }: Props) {
  if (page === "calendar") return <Calendar profile={profile} today={today} open={open} />;
  return <>
    <nav className="tabs" aria-label="Tasks and projects sections">
      <Link href="/tasks" aria-current={!section ? "page" : undefined}>Overview</Link>
      <Link href="/tasks/projects" aria-current={section === "projects" ? "page" : undefined}>Projects</Link>
      <Link href="/tasks/savings-projects" aria-current={section === "savings-projects" ? "page" : undefined}>Savings projects</Link>
    </nav>
    {section === "projects" ? selected ? <ProjectDetail projectId={selected} today={today}/> : <Projects open={open}/> :
      section === "savings-projects" ? <SavingsProjects key={selected ?? "list"} profile={profile} today={today} id={selected} open={open}/> :
      <><Heading title="Tasks & projects"><button className="button primary" onClick={()=>open("task")}><Plus size={17}/>Add task</button></Heading>
        <TaskList today={today}/>
        <ProjectOverview profile={profile} open={open}/></>}
  </>;
}

function ProjectOverview({profile,open}:{profile:Profile;open:Props["open"]}) {
  const projects = useApi<Page<Project>>(API+"projects/");
  const savings = useApi<Page<Goal>>(url("money/goals/",{kind:"project"}));
  const active = (projects.data?.results??[]).filter(project=>project.status==="active").slice(0,3);
  const goals = savings.data?.results.slice(0,3) ?? [];
  return <div className="detail-grid stacked">
    <Card title="Active projects" aside={<Link href="/tasks/projects" className="inline-link">View all <ChevronRight size={15}/></Link>}>
      <ErrorNote error={projects.error}/>
      {projects.isPending ? <Spinner/> : active.length ? active.map(project=><Link className="record-row" key={project.id} href={"/tasks/projects/"+project.id}>
        <span className="row-label"><strong>{project.title}</strong><small>{project.tasks_completed} of {project.tasks_total} tasks</small></span><ChevronRight size={16}/>
      </Link>) : <Empty text="No active projects."/>}
      <button className="text-button" onClick={()=>open("project")}><Plus size={15}/>New project</button>
    </Card>
    <Card title="Savings projects" aside={<Link href="/tasks/savings-projects" className="inline-link">View all <ChevronRight size={15}/></Link>}>
      <ErrorNote error={savings.error}/>
      {savings.isPending ? <Spinner/> : goals.length ? goals.map(goal=><Link className="record-row" key={goal.id} href={"/tasks/savings-projects/"+goal.id}>
        <span className="row-label"><strong>{goal.name}</strong><small>{goal.progress.items_purchased ?? 0} of {goal.progress.items_total ?? 0} purchased</small></span>
        <strong>{cash(goal.target,profile.currency,profile.privacy_mode)}</strong><ChevronRight size={16}/>
      </Link>) : <Empty text="No savings projects yet."/>}
      <button className="text-button" onClick={()=>open("savings-project")}><Plus size={15}/>New savings project</button>
    </Card>
  </div>;
}

function TaskList({today, project}: { today:string; project?: string }) {
  const focus = useSearchParams().get("focus");
  const [filter,setFilter] = useState("");
  const [page,setPage] = useState(1);
  const [selected,setSelected] = useState<string|null>(focus);
  const refresh = useRefresh();
  const tasks = useApi<Page<Task>>(url("tasks/",{project,view:filter,page:String(page)}));
  const snapshot = useApi<Today>(API+"today/");
  return <Card title={project?"Project tasks":"Your tasks"} aside={!project&&<Select placeholder="All tasks" options={[{value:"inbox",label:"Inbox"},{value:"today",label:"Today"},{value:"upcoming",label:"Upcoming"},{value:"overdue",label:"Overdue"}]} value={filter} onChange={(value)=>{setFilter(value);setPage(1);}}/>}>
    <ErrorNote error={tasks.error} />{tasks.isPending?<Spinner/>:tasks.data?.results.length?tasks.data.results.map((task)=>{
      const priority = snapshot.data?.priorities.includes(task.id) ?? false;
      const recurring = task.frequency !== "once";
      return <div className={"record-row"+(task.id===focus?" highlighted":"")} key={task.id}>
        {!recurring?<Action className={"check-control"+(task.completed_at?" checked":"")} run={async()=>{await write(API+"tasks/"+task.id+"/",{completed:!task.completed_at},{method:"PATCH"});await refresh();}}>{task.completed_at?<CircleCheckBig size={19}/>:<Circle size={19}/>}<span className="sr-only">{task.completed_at?"Reopen ":"Complete "}{task.title}</span></Action>:
          <Link href="/calendar" className="icon-btn" aria-label={"Open calendar for "+task.title}><CalendarDays size={18}/></Link>}
        <button className={"row-label table-link"+(task.completed_at?" completed":"")} onClick={()=>setSelected(task.id)}><span><strong>{task.title}</strong><small>{dueLabel(task.due,today)}{recurring?" · "+human(task.frequency):""}</small></span></button>
        {task.priority>0&&<Status tone={task.priority===3?"amber":"muted"} label={priorities[task.priority]?.label??"Priority"}/>}
        <Action className={"icon-btn star"+(priority?" flagged":"")} run={async()=>{
          const planned = snapshot.data?.priorities??[];
          const next = priority ? planned.filter((id)=>id!==task.id):[...planned,task.id];
          await write(API+"priorities/",{date:today,period:"daily",tasks:next},{method:"PUT"});await refresh();
        }}><Flag size={17}/><span className="sr-only">{priority?"Remove daily priority":"Set daily priority"}</span></Action>
        <button className="icon-btn" onClick={()=>setSelected(task.id)} aria-label={"Edit "+task.title}><ChevronRight size={17}/></button>
      </div>;
    }):<Empty text="No tasks in this view."/>}
    <Pager data={tasks.data} page={page} setPage={setPage}/>
    {selected&&<TaskDetail id={selected} today={today} onClose={()=>setSelected(null)}/>}
  </Card>;
}

function TaskDetail({id,today,onClose}:{id:string;today:string;onClose:()=>void}) {
  const refresh=useRefresh();
  const task=useApi<Task>(API+"tasks/"+id+"/");
  const projects=useApi<Page<Project>>(API+"projects/");
  const [carry,setCarry]=useState(false);
  const current=task.data;
  return <Modal title={current?.title??"Task details"} onClose={onClose}><ErrorNote error={task.error??projects.error}/>
    {current&&<><Form run={async(data)=>{
      const due=nullable(data,"due");
      const patch={title:str(data,"title"),priority:Number(str(data,"priority")),project_id:nullable(data,"project"),
        ...(due!==current.due?{due}:{})};
      await write(API+"tasks/"+id+"/",patch,{method:"PATCH"});await refresh();
    }} onSuccess={onClose}><Field label="Title" wide><input name="title" defaultValue={current.title} required/></Field>
      <DateField name="due" label="Due date" defaultValue={current.due??undefined} required={false}/>
      <Field label="Project"><Select name="project" defaultValue={current.project_id??""} placeholder="Inbox" options={(projects.data?.results??[]).filter((p)=>p.status!=="archived"||p.id===current.project_id).map((p)=>({value:p.id,label:p.title}))}/></Field>
      <Field label="Priority"><Select name="priority" options={priorities} defaultValue={String(current.priority)}/></Field>
    </Form>
      <div className="toolbar wrap">{!current.completed_at&&current.frequency==="once"&&<button className="button secondary" onClick={()=>setCarry(!carry)}>Carry forward</button>}
        <Action className="button danger" run={async()=>{await write(API+"tasks/"+id+"/",undefined,{method:"DELETE"});await refresh();onClose();}}>Delete task</Action></div>
      {carry&&<Form submit="Reschedule" run={async(data)=>{await write(API+"tasks/"+id+"/carry-forward/",{due:str(data,"due")});await refresh();}} onSuccess={onClose}><DateField name="due" label="New due date" defaultValue={shiftDay(today,1)}/></Form>}</>}
  </Modal>;
}

function Projects({open}:Pick<Props,"open">) {
  const [filter,setFilter]=useState("active");
  const list=useApi<Page<Project>>(API+"projects/");
  const rows=list.data?.results.filter((item)=>!filter||item.status===filter)??[];
  return <><Heading title="Projects" description="Group related tasks and see what’s moving forward."><button className="button primary" onClick={()=>open("project")}><Plus size={17}/>New project</button></Heading>
    <div className="toolbar filters"><Select placeholder="All statuses" options={[{value:"active",label:"Active"},{value:"completed",label:"Completed"},{value:"archived",label:"Archived"}]} value={filter} onChange={setFilter}/></div>
    <ErrorNote error={list.error}/><div className="tile-grid">{rows.map((project)=><Link key={project.id} href={"/tasks/projects/"+project.id} className="project-tile">
      <span className="row between"><span className="tile-icon tint-1"><FolderKanban size={21}/></span><ChevronRight size={18}/></span>
      <h2>{project.title}</h2><p>{project.description||"No description"}</p><progress max={Math.max(1,project.tasks_total)} value={project.tasks_completed} aria-label="Project progress"/>
      <div className="row between"><span>{project.tasks_completed} / {project.tasks_total} tasks</span><span>{project.deadline?niceDay(project.deadline):"No deadline"}</span></div>
    </Link>)}</div>{list.isPending?<Spinner/>:!rows.length&&<Card><Empty text="No projects in this view."/></Card>}</>;
}

function ProjectDetail({projectId,today}:{projectId:string;today:string}) {
  const [mode,setMode]=useState<"edit"|"add"|"delete"|null>(null);
  const path=API+"projects/"+projectId+"/";
  const record=useApi<Project>(path);
  const refresh=useRefresh();
  const project=record.data;
  return <><Link href="/tasks/projects" className="inline-link"><ChevronLeft size={16}/>All projects</Link><ErrorNote error={record.error}/>
    {project&&<><Heading title={project.title} description={project.description||undefined}><div className="toolbar">
      <button className="button secondary" onClick={()=>setMode("edit")}>Edit project</button>
      <button className="button primary" disabled={project.status==="archived"} onClick={()=>setMode("add")}><Plus size={17}/>Add task</button>
    </div></Heading><div className="toolbar project-meta"><Status label={human(project.status)} tone="lilac"/><span>{project.tasks_completed} of {project.tasks_total} complete</span><span>{project.deadline?"Deadline "+niceDay(project.deadline):"No deadline"}</span></div>
      <TaskList today={today} project={project.id}/>
      {mode==="add"&&<QuickForm kind="task" project={project.id} today={today} onClose={()=>setMode(null)}/>}
      {mode==="edit"&&<Modal title="Edit project" onClose={()=>setMode(null)}>
        <Form run={async(data)=>{await write(path,{title:str(data,"title"),description:str(data,"description"),deadline:nullable(data,"deadline"),status:str(data,"status")},{method:"PATCH"});await refresh();}} onSuccess={()=>setMode(null)}>
          <Field label="Title" wide><input name="title" defaultValue={project.title} required/></Field><DateField name="deadline" label="Deadline" defaultValue={project.deadline??undefined} required={false}/>
          <Field label="Status"><Select name="status" defaultValue={project.status} options={[{value:"active",label:"Active"},{value:"completed",label:"Completed"},{value:"archived",label:"Archived"}]}/></Field>
          <Field label="Description" wide><textarea name="description" defaultValue={project.description}/></Field>
        </Form><button className="button danger" onClick={()=>setMode("delete")}>Delete project</button>
      </Modal>}
      {mode==="delete"&&<Modal title="Delete this project?" onClose={()=>setMode(null)}><p className="muted form-intro">Its tasks will move to your inbox.</p>
        <Action className="button danger" run={async()=>{await write(path,undefined,{method:"DELETE"});await refresh();window.location.assign("/tasks/projects");}}>Delete project</Action></Modal>}
    </>}</>;
}

const months=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const monthStep=(anchor:string,offset:number)=>{const date=new Date(anchor+"T12:00:00Z");date.setUTCMonth(date.getUTCMonth()+offset);return date.toISOString().slice(0,10);};

function Calendar({profile,today,open}:Pick<Props,"profile"|"today"|"open">) {
  const [anchor,setAnchor]=useState(today.slice(0,8)+"01");
  const [types,setTypes]=useState(["task","event","project","occurrence","loan"]);
  const [active,setActive]=useState<string|null>(null);
  const [item,setItem]=useState<CalendarItem|null>(null);
  const [settle,setSettle]=useState(false);
  const refresh=useRefresh();
  const monthEnd=shiftDay(monthStep(anchor,1),-1);
  const index=(new Date(anchor+"T12:00:00Z").getUTCDay()+13-profile.week_start)%7;
  const weekdays=[...months.slice(profile.week_start),...months.slice(0,profile.week_start)];
  const first=shiftDay(anchor,-index);
  const span=Math.ceil((index+Number(monthEnd.slice(-2)))/7)*7;
  const days=Array.from({length:span},(_,i)=>shiftDay(first,i));
  const calendar=useApi<{items:CalendarItem[]}>(url("calendar/",{from:first,to:days.at(-1),types:types.length?types.join(","):"none"}));
  const grouped=new Map<string,CalendarItem[]>();
  for(const row of calendar.data?.items??[]) grouped.set(row.due,[...(grouped.get(row.due)??[]),row]);
  const typeNames={task:"Tasks",event:"Events",project:"Projects",occurrence:"Bills",loan:"Loans"};
  const selected=active??(today>=first&&today<=(days.at(-1)??today)?today:anchor);
  return <><Heading title="Calendar" description="See deadlines, payments, and appointments together."><button className="button primary" onClick={()=>open("event")}><Plus size={17}/>Add event</button></Heading>
    <Card><div className="calendar-toolbar"><div className="row"><button className="icon-btn" aria-label="Previous month" onClick={()=>{setAnchor(monthStep(anchor,-1));setActive(null);}}><ChevronLeft size={19}/></button>
      <h2>{niceDay(anchor,{month:"long",year:"numeric"})}</h2><button className="icon-btn" aria-label="Next month" onClick={()=>{setAnchor(monthStep(anchor,1));setActive(null);}}><ChevronRight size={19}/></button>
      <button className="button secondary" onClick={()=>{setAnchor(today.slice(0,8)+"01");setActive(today);}}>Today</button></div>
      <div className="filter-chips">{Object.entries(typeNames).map(([type,label])=><button key={type} aria-pressed={types.includes(type)} onClick={()=>setTypes(types.includes(type)?types.filter((t)=>t!==type):[...types,type])}>{label}</button>)}</div></div>
      <ErrorNote error={calendar.error}/>
      <div className="calendar-grid">
        {weekdays.map((day)=><span className="weekday" key={day}>{day}</span>)}
        {days.map((day)=><button key={day} className={"calendar-day"+(day===selected?" selected":"")+(day.startsWith(anchor.slice(0,7))?"":" outside")} aria-label={niceDay(day,{day:"numeric",month:"long",year:"numeric"})} onClick={()=>setActive(day)}>
          <span className={"date-num"+(day===today?" now":"")}>{Number(day.slice(-2))}</span>
          {(grouped.get(day)??[]).slice(0,2).map((row)=><span key={row.id+row.type} className={"calendar-chip "+row.type}>{row.label}</span>)}
          {(grouped.get(day)?.length??0)>2&&<small>+{(grouped.get(day)?.length??0)-2}</small>}
        </button>)}
      </div>
    </Card>
    <Card title={niceDay(selected,{weekday:"long",month:"long",day:"numeric"})} className="stacked">
      {calendar.isPending?<Spinner/>:grouped.get(selected)?.length?grouped.get(selected)?.map((row)=><button className="record-row row-button" key={row.id+row.type} onClick={()=>{setItem(row);setSettle(false);}}>
        <span className={"calendar-dot "+row.type}/><span className="row-label"><strong>{row.label}</strong><small>{human(row.type==="occurrence"?"bill":row.type)}</small></span>{row.amount&&<strong>{cash(Math.abs(Number(row.amount)),profile.currency,profile.privacy_mode)}</strong>}<ChevronRight size={16}/></button>):<Empty text="No items on this day."/>}
    </Card>
    {item&&item.type==="event"&&<EventDetails item={item} onClose={()=>setItem(null)}/>}
    {item&&item.type==="task"&&<Modal title={item.label} onClose={()=>setItem(null)}><CalendarTask item={item} onClose={()=>setItem(null)}/></Modal>}
    {item&&(item.type==="loan"||item.type==="occurrence") && (settle ?
      <SettlementForm item={{...item,type:item.type,amount:item.amount??"0",account_id:null}} today={today} onClose={()=>setItem(null)}/> :
      <Modal title={item.label} onClose={()=>setItem(null)}><p className="form-intro">{niceDay(item.due)} · {cash(Math.abs(Number(item.amount??0)),profile.currency,profile.privacy_mode)}</p><button className="button primary" onClick={()=>setSettle(true)}>{Number(item.amount)>0?"Record receipt":"Record payment"}</button></Modal>)}
    {item?.type==="project"&&<Modal title={item.label} onClose={()=>setItem(null)}><Link className="button primary" href={"/tasks/projects/"+item.id}>Open project</Link></Modal>}
  </>;
}
function CalendarTask({item,onClose}:{item:CalendarItem;onClose:()=>void}) {
  const data=useApi<Task>(API+"tasks/"+item.id+"/");
  const refresh=useRefresh();
  return <><ErrorNote error={data.error}/>{data.isPending?<Spinner/>:data.data&&<>
    <p className="form-intro">{niceDay(item.due)} · {human(data.data.frequency)}</p>
    <Action className="button primary" run={async()=>{
      if(data.data?.frequency==="once") await write(API+"tasks/"+item.id+"/",{completed:!item.completed_at},{method:"PATCH"});
      else await write(API+"tasks/"+item.id+"/occurrence/",{original_due:item.original_due,completed:!item.completed_at});
      await refresh();onClose();
    }}><Check size={17}/>{item.completed_at?"Reopen task":"Mark complete"}</Action></>}</>;
}

function localTime(value:string) {
  const date=new Date(value);
  return new Date(date.getTime()-date.getTimezoneOffset()*60000).toISOString().slice(0,16);
}
function EventDetails({item,onClose}:{item:CalendarItem;onClose:()=>void}) {
  const endpoint=API+"events/"+item.id+"/";
  const event=useApi<PlannerEvent>(endpoint);
  const refresh=useRefresh();
  return <Modal title={item.label} onClose={onClose}><ErrorNote error={event.error}/>
    {event.data&&<><Form run={async(data)=>{await write(endpoint,{title:str(data,"title"),starts_at:new Date(str(data,"start")).toISOString(),ends_at:new Date(str(data,"end")).toISOString()},{method:"PATCH"});await refresh();}} onSuccess={onClose}>
      <Field label="Title" wide><input name="title" defaultValue={event.data.title} required/></Field>
      <Field label="Starts at"><input name="start" type="datetime-local" defaultValue={localTime(event.data.starts_at)} required/></Field>
      <Field label="Ends at"><input name="end" type="datetime-local" defaultValue={localTime(event.data.ends_at)} required/></Field>
    </Form><Action className="button danger" run={async()=>{await write(endpoint,undefined,{method:"DELETE"});await refresh();onClose();}}>Delete event</Action></>}
  </Modal>;
}
