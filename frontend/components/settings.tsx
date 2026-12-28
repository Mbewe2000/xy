"use client";

import { ArrowDownToLine, ChevronLeft, Code2, FileUp, LogOut, Shield, UserRound } from "lucide-react";
import { useState } from "react";
import { API, AUTH, ApiError, download, type Page, read, url, useApi, useRefresh, write } from "@/lib/api";
import { AppLink, usePlaceParam } from "@/lib/navigation";
import { cash, human, niceDay } from "@/lib/format";
import type { ImportBatch, Profile, Receipt } from "@/lib/types";
import { AccountField, accountChoices, useAccounts } from "./forms";
import { DetailedReports } from "./reports";
import { Action, Card, ConfirmDelete, Empty, ErrorNote, Field, Form, Heading, Modal, Pager, Select, Spinner, Status, str } from "./ui";

type Envelope<T>={data:T;meta?:Record<string,string>};
type Session = {id:number;user_agent:string;ip:string;is_current:boolean;created_at:number};
type EmailIdentity = {email:string;verified:boolean;primary:boolean};
type Authenticator={type:string;created_at:number;last_used_at:number|null;codes?:string[]};

export function AccountSettings({profile,today,onSignOut}:{profile:Profile;today:string;onSignOut:()=>Promise<void>}) {
  const tab=usePlaceParam("tab")??"profile";
  const refresh=useRefresh();
  return <><AppLink href="/" className="inline-link back-link"><ChevronLeft size={16}/>Home</AppLink>
    <Heading title="Settings" description="Manage your preferences, security, and data."><Action run={onSignOut}><LogOut size={16}/>Sign out</Action></Heading>
    <div className="sheet"><nav className="tabs" aria-label="Settings sections">
      {[["profile","Profile"],["security","Security"],["reports","Detailed reports"],["data","Data & downloads"],["api","API tools"]].map(([value,label])=>
        <AppLink inPlace href={value==="profile"?"/settings":"/settings?tab="+value} aria-current={tab===value?"page":undefined} key={value}>{label}</AppLink>)}
    </nav>
    {tab==="profile"&&<Card title="Your preferences" aside={<span className="tile-icon small tint-0"><UserRound size={18}/></span>}>
      <Form submit="Save preferences" run={async(data)=>{
        await write(API+"me/",{first_name:str(data,"first_name"),last_name:str(data,"last_name"),timezone:str(data,"timezone"),
          currency:str(data,"currency"),theme:str(data,"theme"),week_start:Number(str(data,"week_start")),cycle_start:Number(str(data,"cycle_start")),
          privacy_mode:data.has("privacy_mode"),reminders_enabled:data.has("reminders_enabled")},{method:"PATCH"});
        await refresh();
      }}>
        <Field label="First name"><input name="first_name" defaultValue={profile.first_name}/></Field>
        <Field label="Last name"><input name="last_name" defaultValue={profile.last_name}/></Field>
        <Field label="Timezone"><input name="timezone" defaultValue={profile.timezone} required/></Field>
        <Field label="Currency"><Select name="currency" defaultValue={profile.currency} options={["ZMW","USD","EUR","GBP","ZAR"].map((value)=>({value,label:value}))}/></Field>
        <Field label="Theme"><Select name="theme" defaultValue={profile.theme} options={["system","light","dark"].map((value)=>({value,label:human(value)}))}/></Field>
        <Field label="Start day of week"><Select name="week_start" defaultValue={String(profile.week_start)} options={["Monday","Tuesday","Wednesday","Thursday","Friday","Saturday","Sunday"].map((label,index)=>({value:String(index),label}))}/></Field>
        <Field label="Monthly cycle start day"><input name="cycle_start" type="number" min={1} max={31} defaultValue={profile.cycle_start} required/></Field>
        <label className="check-field"><input name="privacy_mode" type="checkbox" defaultChecked={profile.privacy_mode}/>Hide money amounts</label>
        <label className="check-field"><input name="reminders_enabled" type="checkbox" defaultChecked={profile.reminders_enabled}/>Enable email reminders</label>
      </Form>
    </Card>}
    {tab==="security"&&<Security onSignOut={onSignOut} />}
    {tab==="reports"&&<DetailedReports profile={profile} today={today}/>}
    {tab==="data"&&<DataTools profile={profile} today={today} onSignOut={onSignOut} />}
    {tab==="api"&&<ApiTools />}</div>
  </>;
}
function Security({onSignOut}:{onSignOut:()=>Promise<void>}) {
  const sessions=useApi<Envelope<Session[]>>(AUTH+"auth/sessions");
  const emails=useApi<Envelope<EmailIdentity[]>>(AUTH+"account/email");
  const mfa=useApi<Envelope<Authenticator[]>>(AUTH+"account/authenticators");
  const [fresh,setFresh]=useState(false);
  const [setup,setSetup]=useState<{secret?:string;totp_url?:string}|null>(null);
  const [codes,setCodes]=useState<string[]>([]);
  const refresh=useRefresh();
  const authenticator=mfa.data?.data.some((item)=>item.type==="totp");
  return <>
    <div className="detail-grid"><Card title="Password & security" aside={<span className="tile-icon small tint-0"><Shield size={18}/></span>}>
      <h3 className="subheading">Confirm your identity</h3>
      <Form submit="Reauthenticate" run={async(data)=>{await write(AUTH+"auth/reauthenticate",{password:String(data.get("password")??"")});setFresh(true);}}>
        <Field label="Current password" wide><input name="password" type="password" autoComplete="current-password" required/></Field>
      </Form>{fresh&&<p className="notice" role="status">Identity confirmed for sensitive actions.</p>}
      <h3 className="subheading">Change password</h3>
      <Form submit="Update password" run={async(data)=>{
        try { await write(AUTH+"account/password/change",{current_password:String(data.get("current_password")??""),new_password:String(data.get("new_password")??"")}); }
        catch(error){if(!(error instanceof ApiError&&error.status===401&&fresh))throw error;}
        await onSignOut();
      }}>
        <Field label="Current password"><input name="current_password" type="password" autoComplete="current-password" required/></Field>
        <Field label="New password"><input name="new_password" type="password" autoComplete="new-password" required/></Field>
      </Form>
    </Card><Card title="Active sessions">
      <ErrorNote error={sessions.error}/>
      {sessions.data?.data.map((item)=><div className="detail-line" key={item.id}><span>{item.is_current?"This browser":"Other device"}<small>{item.ip} · {new Date(item.created_at*1000).toLocaleDateString()}</small></span>
        {item.is_current?<Status tone="green" label="Current"/>:<Action run={async()=>{await write(AUTH+"auth/sessions",{sessions:[item.id]},{method:"DELETE"});await refresh();}}>Revoke</Action>}</div>)}
      <Action run={onSignOut}>Sign out</Action>
    </Card></div>
    <div className="detail-grid stacked"><Card title="Email addresses">
      <ErrorNote error={emails.error}/>
      {emails.data?.data.map((item)=><div className="email-item" key={item.email}><div><strong>{item.email}</strong><small>{item.primary?"Primary · ":""}{item.verified?"Verified":"Pending verification"}</small></div>
        <div className="toolbar wrap">{!item.verified&&<Action done="Sent" run={async()=>{await write(AUTH+"account/email",{email:item.email},{method:"PUT"});}}>Resend</Action>}
          {item.verified&&!item.primary&&<Action run={async()=>{await write(AUTH+"account/email",{email:item.email},{method:"PATCH"});await refresh();}}>Make primary</Action>}
          {!item.primary&&<Action run={async()=>{await write(AUTH+"account/email",{email:item.email},{method:"DELETE"});await refresh();}}>Remove</Action>}</div></div>)}
      <Form submit="Add email" run={async(data)=>{await write(AUTH+"account/email",{email:str(data,"email")});await refresh();}}><Field label="New email" wide><input name="email" type="email" required/></Field></Form>
    </Card><Card title="Two-factor authentication">
      <ErrorNote error={mfa.error}/><p className="form-intro muted">{authenticator?"Your authenticator app is enabled.":"Add an authenticator app to protect your account."}</p>
      {authenticator?<><div className="toolbar wrap"><Action run={async()=>{const result=await read<Envelope<Authenticator>>(AUTH+"account/authenticators/recovery-codes");setCodes(result.data.codes??[]);}}>View recovery codes</Action>
        <Action run={async()=>{const result=await write<Envelope<Authenticator>>(AUTH+"account/authenticators/recovery-codes");setCodes(result.data.codes??[]);}}>Generate new codes</Action></div>
        <Action className="button secondary" run={async()=>{await write(AUTH+"account/authenticators/totp",undefined,{method:"DELETE"});setCodes([]);await refresh();}}>Disable authenticator</Action></>:
        <Action run={async()=>{try{await read(AUTH+"account/authenticators/totp");}
          catch(error){if(error instanceof ApiError&&error.status===404){const payload=error.data as {meta?:{secret:string;totp_url:string}};if(payload.meta){setSetup(payload.meta);return;}}throw error;}}}>Set up authenticator</Action>}
      {codes.length>0&&<ul className="recovery-codes">{codes.map((code)=><li key={code}><code>{code}</code></li>)}</ul>}
    </Card></div>
    {setup&&<Modal title="Set up authenticator" onClose={()=>setSetup(null)}><p className="form-intro muted">Enter this key in your authenticator, then verify the current six-digit code.</p><code className="secret-code">{setup.secret}</code>
      <Form submit="Enable authenticator" run={async(data)=>{await write(AUTH+"account/authenticators/totp",{code:str(data,"code")});await refresh();}} onSuccess={()=>setSetup(null)}>
        <Field label="Verification code" wide><input name="code" inputMode="numeric" autoComplete="one-time-code" required/></Field>
      </Form></Modal>}
  </>;
}

function DataTools({profile,today,onSignOut}:{profile:Profile;today:string;onSignOut:()=>Promise<void>}) {
  const accounts=useAccounts();
  const [batchPage,setBatchPage]=useState(1);
  const batches=useApi<Page<ImportBatch>>(url("money/imports/",{page:String(batchPage)}));
  const [removeBatch,setRemoveBatch]=useState<ImportBatch>();
  const [from,setFrom]=useState("");
  const [to,setTo]=useState("");
  const [preview,setPreview]=useState<ImportBatch|null>(null);
  const [deleting,setDeleting]=useState(false);
  const refresh=useRefresh();
  return <>
    <div className="detail-grid"><Card title="Export your data" aside={<span className="tile-icon small tint-2"><ArrowDownToLine size={18}/></span>}>
      <div className="toolbar filters">
        <Field label="From"><input type="date" value={from} max={to||undefined} onChange={event=>setFrom(event.target.value)}/></Field>
        <Field label="To"><input type="date" value={to} min={from||undefined} onChange={event=>setTo(event.target.value)}/></Field>
      </div>
      <div className="toolbar wrap"><Action run={()=>download(url("money/transactions/export/",{from,to}),"daybook-transactions.csv")}>Download transactions CSV</Action>
        <Action run={()=>download(API+"me/export/","daybook-data.zip")}>Download planner archive</Action></div>
    </Card><Card title="Account removal"><p className="form-intro muted">Permanently remove your profile and all planner records.</p>
      <button className="button danger" onClick={()=>setDeleting(true)}>Delete account</button>
    </Card></div>
    <ReceiptDownloads/>
    <Card title="Import transactions" className="stacked" aside={<span className="tile-icon small tint-0"><FileUp size={18}/></span>}>
      <p className="form-intro muted">Upload a CSV with date and amount columns. You can review every row before posting it.</p>
      <Form submit="Preview CSV" run={async(data)=>{
        const file=data.get("file");
        if(!(file instanceof File)||!file.size)throw new Error("Choose a CSV file.");
        const mapping:Record<string,string>={};
        for(const field of ["date","amount","kind","payee","category"])if(str(data,field))mapping[field]=str(data,field);
        const batch=await write<ImportBatch>(API+"money/imports/",{account:str(data,"account"),csv:await file.text(),mapping,date_style:str(data,"date_style")});
        setPreview(batch);await refresh();
      }}><AccountField accounts={accountChoices(accounts.data?.results)}/>
        <Field label="Date format"><Select name="date_style" options={[{value:"iso",label:"YYYY-MM-DD"},{value:"day_first",label:"DD/MM/YYYY"}]}/></Field>
        <Field label="CSV file" wide><input type="file" name="file" accept=".csv,text/csv" required/></Field>
        <details className="wide-field"><summary>Map CSV columns</summary><div className="form-grid">
          {["date","amount","kind","payee","category"].map((field)=><Field key={field} label={human(field)+" header"}><input name={field} placeholder={field}/></Field>)}
        </div></details>
      </Form>
    </Card>
    <Card title="Import history" className="stacked"><ErrorNote error={batches.error}/>
      {batches.data?.results.length?batches.data.results.map((batch)=><div className="detail-line" key={batch.id}><span>{batch.data.rows.length} rows{batch.committed_at?" · "+niceDay(batch.committed_at.slice(0,10)):" · Preview"}</span>
        <div className="toolbar wrap">{batch.undone_at?<Status label="Reversed"/>:batch.committed_at?<Action run={async()=>{await write(API+"money/imports/"+batch.id+"/undo/");await refresh();}}>Undo import</Action>:
          <button className="button secondary" onClick={()=>setPreview(batch)}>Review</button>}
          <button className="button danger" onClick={()=>setRemoveBatch(batch)}>Delete import</button></div></div>):<Empty text="No imports yet."/>}
      <Pager data={batches.data} page={batchPage} setPage={setBatchPage}/>
    </Card>
    {removeBatch&&<ConfirmDelete title="Delete this import?" description="The import history record is removed. Any posted transactions stay in your ledger."
      onClose={()=>setRemoveBatch(undefined)} run={async()=>{await write(API+"money/imports/"+removeBatch.id+"/",undefined,{method:"DELETE"});await refresh();}}/>}
    {preview&&<Modal title="Review import" onClose={()=>setPreview(null)} wide>
      {preview.data.errors.map((item)=><p key={item.row} className="notice error">Row {item.row} · {item.error}</p>)}
      <Form submit="Post selected rows" run={async(data)=>{
        const rows=data.getAll("rows").map(Number);
        if(!rows.length)throw new Error("Select at least one valid row.");
        await write(API+"money/imports/"+preview.id+"/commit/",{rows,include_duplicates:data.has("duplicates")});await refresh();
      }} onSuccess={()=>setPreview(null)}>
        {preview.data.rows.map((row)=><label key={row.row} className="check-field wide-field"><input name="rows" type="checkbox" value={row.row} defaultChecked={!row.duplicate}/>
          {niceDay(row.date)} · {row.payee||"Transaction"} · {cash(row.amount,profile.currency,profile.privacy_mode)} {row.duplicate&&"· Possible duplicate"}</label>)}
        <label className="check-field wide-field"><input type="checkbox" name="duplicates"/>Post selected duplicates too</label>
      </Form>
    </Modal>}
    {deleting&&<Modal title="Permanently delete account" onClose={()=>setDeleting(false)}>
      <Form submit="Confirm deletion" run={async(data)=>{
        if(str(data,"confirmation")!=="DELETE")throw new Error("Type DELETE to confirm.");
        await write(AUTH+"auth/reauthenticate",{password:String(data.get("password")??"")});
        await write(API+"me/delete/",{confirmation:"DELETE"});await onSignOut();
      }}><Field label="Password" wide><input name="password" type="password" autoComplete="current-password" required/></Field>
        <Field label="Type DELETE" wide><input name="confirmation" placeholder="DELETE" required/></Field>
      </Form>
    </Modal>}
  </>;
}

function ReceiptDownloads() {
  const [page,setPage]=useState(1);
  const files=useApi<Page<Receipt>>(url("money/receipts/",{page:String(page)}));
  return <Card title="Receipt downloads" className="stacked">
    <ErrorNote error={files.error}/>
    {files.isPending?<Spinner/>:files.data?.results.length?files.data.results.map(file=><div className="detail-line" key={file.id}>
      <span>{file.filename}</span><Action run={()=>download(API+"money/receipts/"+file.id+"/download/",file.filename)}><ArrowDownToLine size={15}/>Download</Action>
    </div>):<Empty text="No receipts uploaded."/>}
    <Pager data={files.data} page={page} setPage={setPage}/>
  </Card>;
}

type Schema={paths:Record<string,Record<string,{summary?:string;operationId?:string}>>};
function ApiTools() {
  const schema=useApi<Schema>(API+"schema/?format=json");
  const [action,setAction]=useState("");
  const [result,setResult]=useState("");
  const operations=Object.entries(schema.data?.paths??{}).flatMap(([path,methods])=>Object.keys(methods)
    .filter((method)=>["get","post","put","patch","delete"].includes(method)).map((method)=>({value:method.toUpperCase()+" "+path,label:method.toUpperCase()+" "+path})));
  const [method,template]=action.split(" ");
  return <Card title="API tools" aside={<span className="tile-icon small tint-0"><Code2 size={18}/></span>}>
    <ErrorNote error={schema.error}/>{schema.isPending&&<Spinner/>}
    <p className="form-intro muted">Browse the planner API and run an operation in your current session. Write operations change your records.</p>
    <Form key={action} submit="Run API request" run={async(data,key)=>{
      const route=str(data,"path");
      if(!route.startsWith("/api/v1/")||route.includes("..")||route.includes("{"))throw new Error("Enter a planner path and replace all placeholders.");
      const payload=str(data,"payload");
      const response=method==="GET"?await read(route):await write(route,payload?JSON.parse(payload):undefined,{method,key});
      setResult(response===undefined?"Completed (204).":typeof response==="string"?response:JSON.stringify(response,null,2));
    }}>
      <Field label="Operation" wide><Select options={operations} value={action} onChange={(value)=>{setAction(value);setResult("");}} placeholder="Choose an operation" required/></Field>
      {template&&<Field label="Path and query" wide><input name="path" defaultValue={template} required/></Field>}
      {method&&method!=="GET"&&<Field label="JSON body" wide><textarea name="payload" rows={5} placeholder='{"name":"Example"}'/></Field>}
    </Form>{result&&<pre className="api-result">{result}</pre>}
  </Card>;
}
