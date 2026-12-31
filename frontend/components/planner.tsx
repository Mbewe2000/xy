"use client";

import { CalendarDays, ChevronLeft, ChevronRight, Circle, CircleCheck, Flag, Folder, Plus } from "./icons";
import { type CSSProperties, useLayoutEffect, useRef, useState } from "react";
import { API, type Page, url, useApi, useRefresh, write } from "@/lib/api";
import { AppLink, navigate, takeStack, useFocusedRecord } from "@/lib/navigation";
import { cash, dueLabel, human, niceDay, shiftDay } from "@/lib/format";
import type { CalendarItem, Goal, PlannerEvent, Profile, Project, Task, Today } from "@/lib/types";
import { DateField, QuickForm, type QuickKind, SettlementForm } from "./forms";
import { ScreenHeader } from "./mobile";
import { MoneyIcon } from "./money-icon";
import { SavingsProjects } from "./savings-projects";
import { Action, Card, Empty, ErrorNote, Field, Form, Heading, Modal, nullable, Pager, Select, Skeleton, Status, str } from "./ui";

const priorities = ["None","Low","Normal","High"].map((label,index)=>({value:String(index),label}));
type Props = { profile: Profile; today: string; section?: string; selected?: string; origin: string; open: (kind: QuickKind) => void };
const sections = [["", "Overview"], ["projects", "Projects"], ["savings-projects", "Savings projects"]];

export function Planner({ profile, today, section = "", selected, open, origin }: Props) {
  if (selected && section === "projects") return <ProjectDetail key={selected} projectId={selected} today={today}/>;
  if (selected && section === "savings-projects") return <SavingsProjects key={selected} profile={profile} today={today} id={selected}/>;
  const [kind, label]: [QuickKind, string] = section === "projects" ? ["project", "New project"] : section === "savings-projects" ? ["savings-project", "New savings project"] : ["task", "Add task"];
  const parent = origin === "/" ? "Home" : origin === "/calendar" ? "Calendar" :
    origin.startsWith("/reports") ? "Analytics" : "Settings";
  return <div className="mobile-screen planner-screen">
    <ScreenHeader title="Tasks & projects" back={[origin, parent]}>
      <button className="create-button" aria-label={label} onClick={() => open(kind)}><Plus size={21}/></button>
    </ScreenHeader>
    <nav className="segments" aria-label="Tasks and projects sections">{sections.map(([key,name])=>
        <AppLink inPlace key={key} href={"/tasks"+(key&&"/"+key)} aria-current={section===key ? "page" : undefined}>{name}</AppLink>)}</nav>
    {!section && <ProjectRail open={open}/>}
    {section === "projects" ? <Projects/> : section === "savings-projects" ? <SavingsProjects profile={profile} today={today}/> : <TaskList today={today}/>}
  </div>;
}

const initials = (name: string) => name.trim().split(/\s+/).slice(0,2).map((word)=>[...word][0]).join("").toUpperCase();

/** Active projects and savings projects as progress rings. */
function ProjectRail({open}:Pick<Props,"open">) {
  const projects = useApi<Page<Project>>(API+"projects/");
  const savings = useApi<Page<Goal>>(url("money/goals/",{kind:"project"}));
  const rings = [
    ...(projects.data?.results??[]).filter((project)=>project.status==="active").map((project)=>({id:project.id,name:project.title,href:"/tasks/projects/"+project.id,done:project.tasks_completed,total:project.tasks_total,unit:"tasks"})),
    ...(savings.data?.results??[]).map((goal)=>({id:goal.id,name:goal.name,href:"/tasks/savings-projects/"+goal.id,done:goal.progress.items_purchased??0,total:goal.progress.items_total??0,unit:"bought"})),
  ];
  return <><ErrorNote error={projects.error??savings.error}/><div className="circle-rail">
    {rings.map((ring,index)=><AppLink className="circle-item" href={ring.href} key={ring.id}>
      <span className={"circle tone-"+index%3} style={{"--done":(ring.total?ring.done/ring.total*100:0)+"%"} as CSSProperties}><span>{initials(ring.name)}</span></span>
      <strong>{ring.name}</strong><small>{ring.done} of {ring.total} {ring.unit}</small></AppLink>)}
    <button className="circle-item" onClick={()=>open("project")}><span className="circle empty-circle"><Plus size={22}/></span><strong>New project</strong></button>
  </div></>;
}

function TaskList({today, project}: { today:string; project?: string }) {
  const { focus, selected, select: setSelected } = useFocusedRecord();
  const [filter,setFilter] = useState("");
  const [page,setPage] = useState(1);
  const refresh = useRefresh();
  const tasks = useApi<Page<Task>>(url("tasks/",{project,view:filter,page:String(page)}));
  const snapshot = useApi<Today>(API+"today/");
  return <Card title={project?"Project tasks":"Your tasks"} aside={!project&&<Select placeholder="All tasks" options={[{value:"inbox",label:"Inbox"},{value:"today",label:"Today"},{value:"upcoming",label:"Upcoming"},{value:"overdue",label:"Overdue"}]} value={filter} onChange={(value)=>{setFilter(value);setPage(1);}}/>}>
    <ErrorNote error={tasks.error} />{tasks.isPending?<Skeleton shape="list"/>:tasks.data?.results.length?tasks.data.results.map((task)=>{
      const priority = snapshot.data?.priorities.includes(task.id) ?? false;
      const recurring = task.frequency !== "once";
      return <div className={"record-row"+(task.id===focus?" highlighted":"")} key={task.id}>
        {!recurring?<Action className="check-control" checked={!!task.completed_at} run={async()=>{await write(API+"tasks/"+task.id+"/",{completed:!task.completed_at},{method:"PATCH"});await refresh();}}><span className="sr-only">{task.completed_at?"Reopen ":"Complete "}{task.title}</span></Action>:
          <AppLink href="/calendar" className="icon-btn" aria-label={"Open calendar for "+task.title}><CalendarDays size={18}/></AppLink>}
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

/** Spreads the first cards out from Home's card stack while the rest of the page slides in beside them. */
function spread(deck: HTMLElement, from: DOMRect[]) {
  window.scrollTo(0,0);
  const slide = {transform:"translateX("+innerWidth*.45+"px)",opacity:0};
  const cards = [...deck.children] as HTMLElement[];
  cards.forEach((card,index)=>{
    const start = from[index], end = card.getBoundingClientRect();
    card.animate([start?{transformOrigin:"0 0",transform:`translate(${start.left-end.left}px,${start.top-end.top}px) scale(${start.height/end.height})`}:slide,
      {transformOrigin:"0 0",transform:"none"}],{duration:520,delay:index*35,fill:"backwards",easing:"cubic-bezier(.25,1.15,.4,1)"});
  });
  deck.closest(".panel")?.querySelectorAll(".page-heading,.tabs,.toolbar.filters").forEach((part)=>part.animate([slide,{}],{duration:380,easing:"cubic-bezier(.2,.8,.3,1)"}));
}

function Projects() {
  const deck=useRef<HTMLDivElement>(null);
  useLayoutEffect(()=>{
    const from=takeStack();
    // Waits for the page's scroll position to settle; this still runs before the first paint.
    if(from&&!matchMedia("(prefers-reduced-motion: reduce)").matches) requestAnimationFrame(()=>{if(deck.current) spread(deck.current,from);});
  },[]);
  const [filter,setFilter]=useState("active");
  const list=useApi<Page<Project>>(API+"projects/");
  const rows=list.data?.results.filter((item)=>!filter||item.status===filter)??[];
  return <><div className="toolbar filters"><Select placeholder="All statuses" options={[{value:"active",label:"Active"},{value:"completed",label:"Completed"},{value:"archived",label:"Archived"}]} value={filter} onChange={setFilter}/></div>
    <ErrorNote error={list.error}/><div className="project-deck" ref={deck}>{rows.map((project,index)=><AppLink key={project.id} href={"/tasks/projects/"+project.id} className={"bank-card project-card tone-"+index%3}>
      <span className="bank-card-top"><strong>{project.title}</strong><span>{project.deadline?niceDay(project.deadline):"No deadline"}</span></span>
      <span><span className="bank-card-balance">{project.tasks_completed}<span className="cents"> / {project.tasks_total} tasks</span></span>
        <progress max={Math.max(1,project.tasks_total)} value={project.tasks_completed} aria-label="Project progress"/></span>
    </AppLink>)}</div>{list.isPending?<Skeleton shape="list"/>:!rows.length&&<Card><Empty text="No projects in this view."/></Card>}</>;
}

function ProjectDetail({projectId,today}:{projectId:string;today:string}) {
  const [mode,setMode]=useState<"edit"|"add"|"delete"|null>(null);
  const path=API+"projects/"+projectId+"/";
  const record=useApi<Project>(path);
  const refresh=useRefresh();
  const project=record.data;
  return <><AppLink href="/tasks/projects" className="inline-link"><ChevronLeft size={16}/>All projects</AppLink><ErrorNote error={record.error}/>
    {record.isPending && <Skeleton shape="list"/>}
    {project&&<><Heading title={project.title} description={project.description||undefined}><div className="toolbar">
      <button className="button secondary" onClick={()=>setMode("edit")}>Edit project</button>
      <button className="button primary" disabled={project.status==="archived"} onClick={()=>setMode("add")}><Plus size={17}/>Add task</button>
    </div></Heading><div className="toolbar project-meta"><Status label={human(project.status)} tone="lilac"/><span>{project.tasks_completed} of {project.tasks_total} complete</span><span>{project.deadline?"Deadline "+niceDay(project.deadline):"No deadline"}</span></div>
      <div className="sheet"><TaskList today={today} project={project.id}/></div>
      {mode==="add"&&<QuickForm kind="task" project={project.id} today={today} onClose={()=>setMode(null)}/>}
      {mode==="edit"&&<Modal title="Edit project" onClose={()=>setMode(null)}>
        <Form run={async(data)=>{await write(path,{title:str(data,"title"),description:str(data,"description"),deadline:nullable(data,"deadline"),status:str(data,"status")},{method:"PATCH"});await refresh();}} onSuccess={()=>setMode(null)}>
          <Field label="Title" wide><input name="title" defaultValue={project.title} required/></Field><DateField name="deadline" label="Deadline" defaultValue={project.deadline??undefined} required={false}/>
          <Field label="Status"><Select name="status" defaultValue={project.status} options={[{value:"active",label:"Active"},{value:"completed",label:"Completed"},{value:"archived",label:"Archived"}]}/></Field>
          <Field label="Description" wide><textarea name="description" defaultValue={project.description}/></Field>
        </Form><button className="button danger" onClick={()=>setMode("delete")}>Delete project</button>
      </Modal>}
      {mode==="delete"&&<Modal title="Delete this project?" onClose={()=>setMode(null)}><p className="muted form-intro">Its tasks will move to your inbox.</p>
        <Action className="button danger" run={async()=>{await write(path,undefined,{method:"DELETE"});await refresh();navigate("/tasks/projects", true);}}>Delete project</Action></Modal>}
    </>}</>;
}

const months=["Mon","Tue","Wed","Thu","Fri","Sat","Sun"];
const monthStep=(anchor:string,offset:number)=>{const date=new Date(anchor+"T12:00:00Z");date.setUTCMonth(date.getUTCMonth()+offset);return date.toISOString().slice(0,10);};

export function Calendar({profile,today,open}:Pick<Props,"profile"|"today"|"open">) {
  const [anchor,setAnchor]=useState(today.slice(0,8)+"01");
  const [types,setTypes]=useState(["task","event","project","occurrence","loan"]);
  const [active,setActive]=useState<string|null>(null);
  const [item,setItem]=useState<CalendarItem|null>(null);
  const monthEnd=shiftDay(monthStep(anchor,1),-1);
  const index=(new Date(anchor+"T12:00:00Z").getUTCDay()+13-profile.week_start)%7;
  const weekdays=[...months.slice(profile.week_start),...months.slice(0,profile.week_start)];
  const first=shiftDay(anchor,-index);
  const span=Math.ceil((index+Number(monthEnd.slice(-2)))/7)*7;
  const days=Array.from({length:span},(_,i)=>shiftDay(first,i));
  const calendar=useApi<{items:CalendarItem[]}>(url("calendar/",{from:first,to:days.at(-1),types:types.length?types.join(","):"none"}));
  const grouped=new Map<string,CalendarItem[]>();
  for (const row of calendar.data?.items ?? []) {
    const group = grouped.get(row.due);
    if (group) group.push(row);
    else grouped.set(row.due, [row]);
  }
  const typeNames={task:"Tasks",event:"Events",project:"Projects",occurrence:"Bills",loan:"Loans"};
  const visibleDays = active ? [active] : days.filter(day => day >= anchor && day <= monthEnd && grouped.has(day));
  const selectDay = (day: string) => {
    if (day < anchor || day > monthEnd) setAnchor(day.slice(0,8) + "01");
    setActive(day === active ? null : day);
  };
  return <div className="mobile-screen agenda-screen">
    <ScreenHeader title="Calendar" back={["/", "Home"]}>
      <button className="create-button" onClick={()=>open("event")} aria-label="Add event"><Plus size={21}/></button>
    </ScreenHeader>
    <Card className="calendar-card"><div className="calendar-toolbar"><div className="row"><button className="icon-btn" aria-label="Previous month" onClick={()=>{setAnchor(monthStep(anchor,-1));setActive(null);}}><ChevronLeft size={19}/></button>
      <h2>{niceDay(anchor,{month:"long",year:"numeric"})}</h2><button className="icon-btn" aria-label="Next month" onClick={()=>{setAnchor(monthStep(anchor,1));setActive(null);}}><ChevronRight size={19}/></button>
      <button className="button secondary" onClick={()=>{setAnchor(today.slice(0,8)+"01");setActive(today);}}>Today</button></div>
      <div className="filter-chips">{Object.entries(typeNames).map(([type,label])=><button key={type} aria-pressed={types.includes(type)} onClick={()=>setTypes(types.includes(type)?types.filter((t)=>t!==type):[...types,type])}>{label}</button>)}</div></div>
      <ErrorNote error={calendar.error}/>
      <div className="calendar-grid">
        {weekdays.map((day)=><span className="weekday" key={day}>{day}</span>)}
        {days.map((day)=><button key={day} className={"calendar-day"+(day===active?" selected":"")+(day.startsWith(anchor.slice(0,7))?"":" outside")} aria-label={niceDay(day,{day:"numeric",month:"long",year:"numeric"})} aria-pressed={day===active} onClick={()=>selectDay(day)}>
          <span className={"date-num"+(day===today?" now":"")}>{Number(day.slice(-2))}</span>
          {(grouped.get(day)??[]).slice(0,2).map((row)=><span key={row.id+row.type+row.original_due} className={"calendar-chip "+row.type}>{row.label}</span>)}
          {(grouped.get(day)?.length??0)>2&&<small>+{(grouped.get(day)?.length??0)-2}</small>}
        </button>)}
      </div>
    </Card>
    <div className="agenda-heading">
      <h2>{active ? niceDay(active,{weekday:"long",month:"long",day:"numeric"}) : "This month"}</h2>
      {active && <button className="text-button" onClick={()=>setActive(null)}>Show month</button>}
    </div>
    {calendar.isPending ? <Skeleton shape="list"/> : !calendar.error && <Card className="agenda-list">
      {visibleDays.length && (!active || grouped.has(active)) ? visibleDays.map(day =>
        <section key={day}>
          {!active && <h3 className="day-label">{day === today ? "Today" : niceDay(day,{weekday:"long",month:"short",day:"numeric"})}</h3>}
          {grouped.get(day)?.map(row => (
            <button type="button" className="record-row row-button" key={row.type + row.id + row.original_due}
              onClick={()=>setItem(row)}>
              {row.type === "loan" || row.type === "occurrence" ? <MoneyIcon name={row.label} kind={row.type}/> :
                row.type === "project" ? <Folder size={21}/> : row.type === "event" ? <CalendarDays size={21}/> :
                row.completed_at ? <CircleCheck size={21}/> : <Circle size={21}/>}
              <span className="row-label">
                <strong className={row.completed_at ? "completed" : undefined}>{row.label}</strong>
                <small>{row.type === "occurrence" ? (Number(row.amount)>0 ? "Income" : "Bill") : human(row.type)}
                  {row.starts_at && " · " + new Date(row.starts_at).toLocaleTimeString("en-GB",{timeZone:profile.timezone,hour:"2-digit",minute:"2-digit"})}
                </small>
              </span>
              {row.amount && <strong className="line-amount">{cash(row.amount,profile.currency,profile.privacy_mode)}</strong>}
              <ChevronRight size={15}/>
            </button>
          ))}
        </section>
      ) : <Empty text={active ? "No items on this day." : "No items this month."}/>}
    </Card>}
    {item&&item.type==="event"&&<EventDetails item={item} onClose={()=>setItem(null)}/>}
    {item&&item.type==="task"&&<Modal title={item.label} onClose={()=>setItem(null)}><CalendarTask item={item} onClose={()=>setItem(null)}/></Modal>}
    {item && (item.type === "loan" || item.type === "occurrence") &&
      <SettlementForm item={{...item,type:item.type,amount:item.amount ?? "0",account_id:item.account_id ?? null}}
        today={today} onClose={()=>setItem(null)}/>}
    {item?.type==="project"&&<Modal title={item.label} onClose={()=>setItem(null)}><AppLink className="button primary" onClick={()=>setItem(null)} href={"/tasks/projects/"+item.id}>Open project</AppLink></Modal>}
  </div>;
}
function CalendarTask({item,onClose}:{item:CalendarItem;onClose:()=>void}) {
  const data=useApi<Task>(API+"tasks/"+item.id+"/");
  const refresh=useRefresh();
  return <><ErrorNote error={data.error}/>{data.isPending?<Skeleton/>:data.data&&<>
    <p className="form-intro">{niceDay(item.due)} · {human(data.data.frequency)}</p>
    <Action className="button secondary" checked={!!item.completed_at} run={async()=>{
      if(data.data?.frequency==="once") await write(API+"tasks/"+item.id+"/",{completed:!item.completed_at},{method:"PATCH"});
      else await write(API+"tasks/"+item.id+"/occurrence/",{original_due:item.original_due,completed:!item.completed_at});
      await refresh();onClose();
    }}>{item.completed_at?"Reopen task":"Mark complete"}</Action></>}</>;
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
