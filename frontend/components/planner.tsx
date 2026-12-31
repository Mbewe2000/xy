"use client";

import { CalendarDays, ChevronLeft, ChevronRight, Circle, CircleCheck, Ellipsis, Flag, Folder, Plus } from "./icons";
import { type CSSProperties, useRef, useState } from "react";
import { API, type Page, url, useApi, useCollection, useRefresh, write } from "@/lib/api";
import { AppLink, navigate, useFocusedRecord } from "@/lib/navigation";
import { cash, dueLabel, human, niceDay, shiftDay } from "@/lib/format";
import type { CalendarItem, Goal, PlannerEvent, Profile, Project, Task, Today } from "@/lib/types";
import { DateField, QuickForm, type QuickKind, SettlementForm } from "./forms";
import { ScreenHeader } from "./mobile";
import { MoneyIcon } from "./money-icon";
import { SavingsProjects } from "./savings-projects";
import { Action, Card, ConfirmDelete, Empty, ErrorNote, Field, Form, Heading, Modal, nullable, Pager, Select, Skeleton, Status, str } from "./ui";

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
  const projects = useCollection<Project>(API+"projects/");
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
  const { focus, selected, select } = useFocusedRecord();
  const [filter, setFilter] = useState("");
  const [page, setPage] = useState(1);
  const [deleting, setDeleting] = useState<Task | null>(null);
  const opened = useRef<HTMLDivElement | null>(null);
  const refresh = useRefresh();
  const tasks = useApi<Page<Task>>(url("tasks/", { project, view: filter, page: String(page) }));
  const snapshot = useApi<Today>(API + "today/");
  const daily = new Set(snapshot.data?.priorities);
  const occurrences = new Map(snapshot.data?.tasks.map(item => [item.id, item]));

  function reveal(row: HTMLDivElement) {
    if (opened.current !== row) opened.current?.scrollTo({ left: 0 });
    opened.current = row;
  }

  return <>
    {!project && <div className="segments task-filters" role="group" aria-label="Task view">
      {["", "inbox", "today", "upcoming", "overdue"].map(value =>
        <button key={value} aria-pressed={filter === value} onClick={() => { setPage(1); setFilter(value); }}>
          {value ? human(value) : "All"}
        </button>)}
    </div>}
    <Card className="task-list" title={project ? "Project tasks" : "Your tasks"}>
      <ErrorNote error={tasks.error || snapshot.error}/>
      {tasks.isPending ? <Skeleton shape="list"/> : tasks.data?.results.length ? tasks.data.results.map(task => {
        const occurrence = task.frequency === "once" ? undefined : occurrences.get(task.id);
        const date = occurrence?.due ?? task.due;
        const subtitle = [dueLabel(date, today), task.frequency !== "once" && human(task.frequency),
          task.priority > 0 && priorities[task.priority]?.label].filter(Boolean).join(" · ");
        const complete = Boolean(occurrence?.completed_at || task.completed_at);
        return <div key={task.id} className={"task-swipe" + (task.id === focus ? " highlighted" : "")}
          onPointerDown={event => reveal(event.currentTarget)}
          onKeyDown={event => { if (event.key === "Escape") event.currentTarget.scrollTo({ left: 0 }); }}>
          <div className="task-front">
            <div className={"compact-label" + (complete ? " completed" : "")}>
              <strong>{task.title}</strong><small>{subtitle}</small>
            </div>
            {daily.has(task.id) && <Flag size={14} aria-label="Daily priority"/>}
            <button className="icon-btn" onClick={() => select(task.id)} aria-label={"Edit " + task.title}>
              <Ellipsis size={19}/>
            </button>
          </div>
          <div className="task-tools">
            <TaskCompletion task={task} occurrence={occurrence} onDone={() => opened.current?.scrollTo({left:0})}/>
            <button className="button danger" onClick={() => setDeleting(task)}>Delete</button>
          </div>
        </div>;
      }) : <Empty text="No tasks in this view."/>}
      <Pager data={tasks.data} page={page} setPage={setPage}/>
    </Card>
    {selected && <TaskDetail id={selected} today={today} snapshot={snapshot.data}
      onDelete={setDeleting} onClose={() => select(null)}/>}
    {deleting && <ConfirmDelete title={"Delete “" + deleting.title + "”?"}
      description={deleting.frequency !== "once" ? "This removes the whole repeating series." : undefined}
      onClose={() => setDeleting(null)} run={async () => {
        await write(API+"tasks/"+deleting.id+"/", undefined, {method:"DELETE"});
        if (selected === deleting.id) select(null);
        refresh();
      }}/>}
  </>;
}

function TaskCompletion({task, occurrence, onDone}: {task:Task; occurrence?:CalendarItem; onDone:()=>void}) {
  const refresh = useRefresh();
  const recurring = task.frequency !== "once";
  if (recurring && !occurrence?.original_due) {
    return <AppLink className="button" href="/calendar" onClick={onDone}>View dates</AppLink>;
  }
  const completed = Boolean(recurring ? occurrence?.completed_at : task.completed_at);
  return <Action className="button task-complete" run={async () => {
    const path = API + "tasks/" + task.id + "/";
    if (recurring) await write(path + "occurrence/", {original_due:occurrence?.original_due, completed:!completed});
    else await write(path, {completed:!completed}, {method:"PATCH"});
    refresh();
    onDone();
  }}>{completed ? "Reopen" : "Complete"}</Action>;
}

function TaskDetail({id, today, snapshot, onDelete, onClose}: {
  id:string; today:string; snapshot?:Today; onDelete:(task:Task)=>void; onClose:()=>void;
}) {
  const refresh = useRefresh();
  const task = useApi<Task>(API + "tasks/" + id + "/");
  const projects = useCollection<Project>(API + "projects/");
  const [carry, setCarry] = useState(false);
  const current = task.data;
  const priority = snapshot?.priorities.includes(id) ?? false;
  return <Modal title={current?.title ?? "Task details"} onClose={onClose}>
    <ErrorNote error={task.error ?? projects.error}/>
    {task.isPending && <Skeleton/>}
    {current && <>
      <Form className="editor-form" disabled={!projects.data} run={async data => {
        const due = nullable(data,"due");
        await write(API+"tasks/"+id+"/", { title:str(data,"title"), priority:Number(str(data,"priority")),
          project_id:nullable(data,"project"), ...(due !== current.due ? {due} : {}) }, { method:"PATCH" });
        refresh();
      }} onSuccess={onClose}>
        <Field label="Title" wide><input name="title" defaultValue={current.title} required/></Field>
        <DateField name="due" label="Due date" defaultValue={current.due ?? undefined} required={false}/>
        <Field label="Project"><Select name="project" capsules={false} defaultValue={current.project_id ?? ""} placeholder="Inbox"
          options={(projects.data?.results ?? []).filter(p => p.status !== "archived" || p.id === current.project_id)
            .map(p => ({value:p.id, label:p.title}))}/></Field>
        <Field label="Priority" wide><Select name="priority" options={priorities} defaultValue={String(current.priority)}/></Field>
      </Form>
      {snapshot && <Action className="button daily-priority" checked={priority} run={async () => {
        const planned = snapshot.priorities;
        await write(API+"priorities/", { date:today, period:"daily", tasks:priority ? planned.filter(item => item !== id) : [...planned,id] }, {method:"PUT"});
        refresh();
      }}>Daily priority</Action>}
      <div className="sheet-actions">
        <TaskCompletion task={current} occurrence={snapshot?.tasks.find(item => item.id === id)} onDone={onClose}/>
        {!current.completed_at && current.frequency === "once" &&
          <button className="button" aria-expanded={carry} onClick={() => setCarry(!carry)}>Carry forward</button>}
        <button className="button danger" onClick={() => onDelete(current)}>Delete task</button>
      </div>
      {carry && <Form submit="Reschedule" run={async data => {
        await write(API+"tasks/"+id+"/carry-forward/", {due:str(data,"due")});
        refresh();
      }} onSuccess={onClose}><DateField name="due" label="New due date" defaultValue={shiftDay(today,1)}/></Form>}
    </>}
  </Modal>;
}

function Projects() {
  const [filter, setFilter] = useState("active");
  const list = useCollection<Project>(API+"projects/");
  const rows = list.data?.results.filter(item => !filter || item.status === filter) ?? [];
  return <>
    <div className="segments" role="group" aria-label="Project status">
      {["", "active", "completed", "archived"].map(status =>
        <button key={status} aria-pressed={filter === status} onClick={() => setFilter(status)}>{status ? human(status) : "All"}</button>)}
    </div>
    <ErrorNote error={list.error}/>
    <div className="project-deck" key={filter}>{rows.map(project => {
      const percent = project.tasks_total ? Math.round(100 * project.tasks_completed / project.tasks_total) : 0;
      return <AppLink key={project.id} href={"/tasks/projects/"+project.id} className="project-summary">
        <span className="project-monogram">{initials(project.title)}</span>
        <span className="compact-label"><strong>{project.title}</strong>
          <small>{project.tasks_completed} of {project.tasks_total} tasks
            {project.deadline && " · Due " + niceDay(project.deadline)}
            {!filter && " · " + human(project.status)}</small>
        </span>
        <span className="goal-percent">{percent}%</span>
        <progress max={100} value={percent} aria-label="Project progress"/>
      </AppLink>;
    })}</div>
    {list.isPending ? <Skeleton shape="list"/> : !rows.length && <Card><Empty text="No projects in this view."/></Card>}
  </>;
}

function ProjectDetail({projectId,today}:{projectId:string;today:string}) {
  const [mode,setMode]=useState<"edit"|"add"|"delete"|null>(null);
  const path=API+"projects/"+projectId+"/";
  const record=useApi<Project>(path);
  const refresh=useRefresh();
  const project=record.data;
  return <div className="mobile-screen project-detail"><AppLink href="/tasks/projects" className="inline-link"><ChevronLeft size={16}/>All projects</AppLink><ErrorNote error={record.error}/>
    {record.isPending && <Skeleton shape="list"/>}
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
        <Action className="button danger" run={async()=>{await write(path,undefined,{method:"DELETE"});await refresh();navigate("/tasks/projects", true);}}>Delete project</Action></Modal>}
    </>}</div>;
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
