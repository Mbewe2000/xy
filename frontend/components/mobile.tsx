import { ChevronLeft, ChevronRight, Plus } from "./icons";
import type { ReactNode } from "react";
import { human } from "@/lib/format";
import { AppLink } from "./navigation";

export function MonthPicker({ value, onChange }: { value: string; onChange: (value: string) => void }) {
  return <label>Month<input type="month" value={value} onChange={({ target }) => {
    if (/^\d{4}-(0[1-9]|1[0-2])$/.test(target.value) && target.validity.valid) onChange(target.value);
  }}/></label>;
}

export function ScreenHeader({ title, back, children }: {
  title: string; back?: [string, string]; children?: ReactNode;
}) {
  return <header className="screen-header">
    {back && <AppLink href={back[0]} className="parent-link" aria-label={"Back to " + back[1]}><ChevronLeft size={23}/></AppLink>}
    <h1>{title}</h1>
    {children}
  </header>;
}

export function MenuRow({ href, icon, label, detail, value }: {
  href: string; icon?: ReactNode; label: string; detail?: string; value?: string;
}) {
  return <AppLink href={href} className="menu-row">
    {icon && <span className="menu-symbol" aria-hidden="true">{icon}</span>}
    <span className="menu-copy"><strong>{label}</strong>{detail && <small>{detail}</small>}</span>
    {value && <span className="menu-value">{value}</span>}
    <ChevronRight size={17} className="disclosure" aria-hidden="true"/>
  </AppLink>;
}

export function CreateButton({ label, onClick }: { label: string; onClick: () => void }) {
  return <button type="button" className="create-button" aria-label={label} onClick={onClick}>
    <Plus size={21}/>
  </button>;
}

export function SegmentedControl<T extends string>({ label, options, value, onChange, className = "segments" }: {
  label: string;
  options: readonly T[];
  value: T;
  onChange: (option: T) => void;
  className?: string;
}) {
  return <div className={className} data-glass="lens" role="group" aria-label={label}>
    {options.map(option => (
      <button key={option} type="button" aria-pressed={value === option} onClick={() => onChange(option)}>
        {option ? human(option) : "All"}
      </button>
    ))}
  </div>;
}
