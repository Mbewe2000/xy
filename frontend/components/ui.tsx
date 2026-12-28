"use client";

import { ArrowLeft, ArrowRight, Check, ChevronDown, CircleAlert, LoaderCircle, X } from "lucide-react";
import { cloneElement, Component, isValidElement, type FormEvent, type KeyboardEvent, type PointerEvent, type ReactNode, useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import { ApiError, type Page } from "@/lib/api";

export function Spinner() { return <LoaderCircle size={20} className="spinner" aria-label="Loading" />; }
export function ErrorNote({ error }: { error: unknown }) {
  return error ? <p className="notice error" role="alert"><CircleAlert size={17} />{error instanceof Error ? error.message : "Please try again."}</p> : null;
}
export function Empty({ text }: { text: string }) { return <p className="empty">{text}</p>; }
export function Status({ label, tone = "muted" }: { label: string; tone?: string }) { return <span className={"pill " + tone}>{label}</span>; }
export function Card({ children, title, aside, className = "" }: { children: ReactNode; title?: string; aside?: ReactNode; className?: string }) {
  return <section className={"card " + className}>{title && <header className="card-head"><h2>{title}</h2>{aside}</header>}{children}</section>;
}
export function Heading({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{children}</div>;
}
const PHONE = "(max-width: 680px)";
export function usePhone() {
  return useSyncExternalStore((notify) => {
    const query = matchMedia(PHONE);
    query.addEventListener("change", notify);
    return () => query.removeEventListener("change", notify);
  }, () => matchMedia(PHONE).matches, () => false);
}
/** A centered dialog on wide screens and a bottom sheet on phones, where dragging the header down closes it. */
export function Modal({ title, onClose, children, heading, wide = false }: { title: string; onClose: () => void; children: ReactNode; heading?: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDialogElement>(null);
  const drag = useRef<number | null>(null);
  const titleId = useId();
  const phone = usePhone();
  useEffect(() => { const dialog = ref.current; dialog?.showModal(); return () => dialog?.close(); }, []);
  function start(event: PointerEvent<HTMLElement>) {
    if (!phone || (event.target as Element).closest("button,a")) return;
    drag.current = event.clientY;
    event.currentTarget.setPointerCapture(event.pointerId);
    ref.current!.style.transition = "none";
  }
  function move(event: PointerEvent) {
    if (drag.current !== null) ref.current!.style.translate = "0 " + Math.max(0, event.clientY - drag.current) + "px";
  }
  function end(event: PointerEvent) {
    if (drag.current === null) return;
    const distance = event.type === "pointercancel" ? 0 : event.clientY - drag.current;
    drag.current = null;
    ref.current!.style.transition = "";
    ref.current!.style.translate = "";
    if (distance > 100) onClose();
  }
  return <dialog ref={ref} aria-labelledby={titleId} className={wide ? "wide" : ""} onCancel={(event)=>{event.preventDefault();event.stopPropagation();onClose();}}
    onClick={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <div className="dialog-inner"><header className="dialog-header" onPointerDown={start} onPointerMove={move} onPointerUp={end} onPointerCancel={end}>
      <h2 id={titleId} className={heading ? "sr-only" : ""}>{title}</h2>{heading}<button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={21} /></button></header>{children}</div>
  </dialog>;
}
/** Keeps a failure inside its own section, because every tab is mounted on the same page. */
export class Boundary extends Component<{ path: string; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidUpdate(previous: { path: string }) {
    if (this.state.failed && previous.path !== this.props.path) this.setState({ failed: false });
  }
  render() {
    if (!this.state.failed) return this.props.children;
    return <><ErrorNote error={new Error("This section couldn’t be displayed.")} /><button className="button secondary" onClick={() => this.setState({ failed: false })}>Try again</button></>;
  }
}
export function Field({ label, children, wide = false }: { label: string; children: ReactNode; wide?: boolean }) {
  const id = useId();
  const className = wide ? "field wide-field" : "field";
  if (isValidElement<React.ComponentProps<typeof Select>>(children) && children.type === Select) {
    return <div className={className}><span id={id}>{label}</span>{cloneElement(children, { labelledBy: id })}</div>;
  }
  return <label className={className}><span>{label}</span>{children}</label>;
}
type SelectOption = { value: string; label: string; icon?: ReactNode };

export function Select({ options, name, placeholder, defaultValue, value, onChange, required, labelledBy, autoSelectSingle }: {
  options: SelectOption[]; name?: string; placeholder?: string; defaultValue?: string;
  value?: string; onChange?: (value: string) => void; required?: boolean; labelledBy?: string; autoSelectSingle?: boolean;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [saved, setSaved] = useState<string | undefined>(defaultValue);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0, width: 0, maxHeight: 0, columnCount: 1 });
  const choices: SelectOption[] = placeholder ? [{value:"",label:placeholder}, ...options] : options;
  const selected = value ?? saved ?? (autoSelectSingle && options.length === 1 ? options[0].value : choices[0]?.value) ?? "";
  const count = choices.length;
  const index = Math.min(active, Math.max(0, count - 1));
  const current = choices.find(option=>option.value===selected);
  const label = current?.label ?? placeholder ?? "Choose an option";

  useEffect(() => {
    if (!open || !trigger.current || !popup.current) return;
    const button = trigger.current;
    const panel = popup.current;
    function place() {
      const rect = button.getBoundingClientRect();
      const availableWidth = window.innerWidth - 16;
      const maxHeight = window.innerHeight - 16;
      const below = window.innerHeight - rect.bottom - 13;
      const above = rect.top - 13;
      const rows = Math.max(1, Math.floor((Math.max(above, below, maxHeight * 0.65) - 12) / 28));
      const columnCount = Math.max(1, Math.min(3, Math.floor(availableWidth / 215), Math.ceil(count / rows)));
      const width = Math.min(Math.max(rect.width, columnCount * 215), availableWidth);
      const height = panel.offsetHeight;
      const preferredTop = height > below && above > below ? rect.top - height - 5 : rect.bottom + 5;
      setPosition({
        width, maxHeight, columnCount, left: Math.max(8, Math.min(rect.left, window.innerWidth - width - 8)),
        top: Math.max(8, Math.min(preferredTop, window.innerHeight - height - 8)),
      });
    }
    function outside(event: globalThis.PointerEvent) {
      if (!button.contains(event.target as Node) && !panel.contains(event.target as Node)) setOpen(false);
    }
    panel.showPopover();
    place();
    const observer = new ResizeObserver(place);
    observer.observe(panel);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, true);
    return () => {
      observer.disconnect();
      panel.hidePopover();
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place, true);
    };
  }, [open, count]);

  useEffect(() => {
    const panel = popup.current;
    const option = document.getElementById(id + "-" + index);
    if (!open || !panel || !option) return;
    const bounds = panel.getBoundingClientRect();
    const row = option.getBoundingClientRect();
    if (row.top < bounds.top) panel.scrollTop += row.top - bounds.top - 5;
    if (row.bottom > bounds.bottom) panel.scrollTop += row.bottom - bounds.bottom + 5;
  }, [id, index, open, position.maxHeight]);

  function show() {
    setActive(Math.max(0, choices.findIndex((choice) => choice.value === selected)));
    setOpen(true);
  }
  function choose(option: string) {
    setSaved(option);
    setInvalid(false);
    setOpen(false);
    onChange?.(option);
    trigger.current?.focus();
  }
  function keys(event: KeyboardEvent) {
    if (!open && ["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); show(); return; }
    if (!open) return;
    const positions: Record<string, number> = { ArrowDown: index + 1, ArrowUp: index - 1, Home: 0, End: count - 1 };
    if (event.key in positions) {
      event.preventDefault();
      setActive(Math.max(0, Math.min(count - 1, positions[event.key])));
    } else if ((event.key === "Enter" || event.key === " ") && choices[index]) {
      event.preventDefault();
      choose(choices[index].value);
    } else if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      setOpen(false);
      trigger.current?.focus();
    }
  }
  return <div className="select-control" onKeyDown={keys} onBlur={(event) => {
    if (!event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <select className="sr-only" aria-hidden="true" tabIndex={-1} name={name} required={required} value={selected}
      onChange={(event) => choose(event.target.value)} onInvalid={(event) => { event.preventDefault(); setInvalid(true); trigger.current?.focus(); }}>
      {choices.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
    <button ref={trigger} type="button" className="select-trigger" role="combobox" aria-expanded={open} aria-controls={id}
      aria-label={labelledBy ? undefined : placeholder ?? name ?? label} aria-labelledby={labelledBy}
      aria-activedescendant={open && count ? id + "-" + index : undefined} aria-invalid={invalid || undefined}
      aria-required={required || undefined} onClick={() => open ? setOpen(false) : show()}>
      <span className="select-option-label">{current?.icon}<span>{label}</span></span><ChevronDown size={15}/>
    </button>
    <div ref={popup} popover="manual" className="select-popup" style={{top:position.top,left:position.left,width:position.width,maxHeight:position.maxHeight}}>
      <div role="listbox" id={id} style={{columnCount:position.columnCount}} aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : "Options"}>
        {choices.map((option, offset) => <button type="button" role="option" tabIndex={-1} key={option.value} id={id + "-" + offset}
          aria-selected={option.value === selected} data-active={offset === index} onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(option.value)}><span className="select-option-label">{option.icon}<span>{option.label}</span></span>{option.value === selected && <Check size={15}/>}</button>)}
        {!count && <Empty text="No options available."/>}
      </div>
    </div>
    {invalid && <small role="alert">Choose an option.</small>}
  </div>;
}
export function ConfirmDelete({ title, description, label = "Delete", run, onClose }: {
  title: string; description?: string; label?: string; run: () => Promise<unknown>; onClose: () => void;
}) {
  return <Modal title={title} onClose={onClose}>
    {description && <p className="form-intro muted">{description}</p>}
    <div className="toolbar wrap">
      <button type="button" className="button secondary" onClick={onClose}>Cancel</button>
      <Action className="button danger" run={async () => { await run(); onClose(); }}>{label}</Action>
    </div>
  </Modal>;
}
export function Action({ children, run, className = "button secondary", done }: { children: ReactNode; run: () => Promise<unknown>; className?: string; done?: string }) {
  const [state, setState] = useState<{ busy: boolean; error?: unknown; done?: boolean }>({ busy: false });
  return <span className="action-wrap"><button type="button" className={className} disabled={state.busy} onClick={async () => {
    setState({ busy: true });
    try { await run(); setState({ busy: false, done: true }); }
    catch (error) { setState({ busy: false, error }); }
  }}>{state.busy ? <Spinner /> : children}</button><ErrorNote error={state.error} />{state.done && done && <span className="inline-done" role="status"><Check size={14} />{done}</span>}</span>;
}
export function Form({ children, run, submit = "Save", onSuccess }: {
  children: ReactNode; run: (data: FormData, key: string) => Promise<unknown>; submit?: string; onSuccess?: () => void;
}) {
  const [state, setState] = useState<{ busy: boolean; error?: unknown }>({ busy: false });
  const key = useRef<string | null>(null);
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setState({ busy: true });
    try {
      key.current ??= Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
      await run(data, key.current);
      key.current = null;
      setState({ busy: false });
      onSuccess?.();
    }
    catch (error) {
      if (error instanceof ApiError && error.status < 500) key.current = null;
      setState({ busy: false, error });
    }
  }
  return <form className="form" onSubmit={handle}><div className="form-grid">{children}</div><ErrorNote error={state.error} />
    <footer className="form-actions"><button type="submit" disabled={state.busy} className="button primary">{state.busy ? <Spinner /> : submit}</button></footer></form>;
}
export function Pager<T>({ data, page, setPage }: { data?: Page<T>; page: number; setPage: (page: number) => void }) {
  if (!data || (!data.next && !data.previous && page === 1)) return null;
  return <div className="pager"><button className="icon-btn" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ArrowLeft size={16} /></button>
    <span>Page {page}</span><button className="icon-btn" aria-label="Next page" disabled={!data.next} onClick={() => setPage(page + 1)}><ArrowRight size={16} /></button></div>;
}
export const str = (data: FormData, field: string) => String(data.get(field) ?? "").trim();
export const nullable = (data: FormData, field: string) => str(data, field) || null;
