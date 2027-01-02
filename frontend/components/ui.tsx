"use client";

import { ArrowLeft, ArrowRight, Check, ChevronDown, CircleAlert, X } from "./icons";
import { cloneElement, Component, isValidElement, type FormEvent, type KeyboardEvent, type ReactNode, useId, useLayoutEffect, useRef, useState } from "react";
import { SaveReceipt, type Receipt, type ReceiptContext } from "./success-receipt";
import { CompleteSheet, useFeedback, useSaveWave } from "./success-feedback";
import { syncCardVisibility } from "@/lib/card-motion";
import { ApiError, prepareWrite, type Page } from "@/lib/api";

type SkeletonShape = "row" | "list" | "balance" | "inline" | "screen" | "chart";

export function Skeleton({ shape = "row", label = "Loading" }: { shape?: SkeletonShape; label?: string }) {
  return <span role="status" aria-label={label} className={"skeleton skeleton-" + shape}>
    {shape !== "inline" && <><i/><i/><i/></>}
  </span>;
}

export function ErrorNote({ error }: { error: unknown }) {
  return error ? <p className="notice error" role="alert"><CircleAlert size={17} />{error instanceof Error ? error.message : "Please try again."}</p> : null;
}
export function Empty({ text }: { text: string }) { return <p className="empty">{text}</p>; }
export function Status({ label, tone = "muted" }: { label: string; tone?: string }) { return <span className={"pill " + tone}>{label}</span>; }
export function Card({ children, title, aside, className = "" }: { children: ReactNode; title?: string; aside?: ReactNode; className?: string }) {
  return <section data-glass="panel" className={"card " + className}>{title && <header className="card-head"><h2>{title}</h2>{aside}</header>}{children}</section>;
}
export function Heading({ title, description, children }: { title: string; description?: string; children?: ReactNode }) {
  return <div className="page-heading"><div><h1>{title}</h1>{description && <p>{description}</p>}</div>{children}</div>;
}
export function Modal({ title, onClose, children, heading, wide = false, feedback }: {
  title: string; onClose: () => void; children: ReactNode; heading?: ReactNode; wide?: boolean; feedback?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [receipt, complete] = useState<Receipt>();
  const titleId = useId();
  const closeOnClick = useRef(false);
  useLayoutEffect(() => {
    const dialog = ref.current!;
    // Coalesce a development remount before showModal forces layout and focus.
    let mounted = true;
    queueMicrotask(() => {
      if (!mounted || !dialog.isConnected) return;
      if (dialog.querySelector("form")) prepareWrite();
      dialog.showModal();
      syncCardVisibility();
    });
    return () => {
      mounted = false;
      if (dialog.open) {
        dialog.close();
        syncCardVisibility();
      }
    };
  }, []);
  return <dialog ref={ref} data-glass="overlay" aria-labelledby={receipt || feedback ? undefined : titleId}
    aria-label={receipt ? "Complete" : feedback ? title : undefined} style={receipt ? { height: receipt.height } : undefined}
    className={feedback ? "saved-screen" : wide ? "wide" : ""}
    onCancel={event => {
      event.preventDefault(); event.stopPropagation();
      if (!event.currentTarget.querySelector(':scope > .save-wave[data-complete="false"]')) onClose();
    }}
    onPointerDown={event => {
      closeOnClick.current = event.target === event.currentTarget && !event.currentTarget.querySelector(':scope > .save-wave[data-complete="false"],.select-trigger[aria-expanded="true"]');
    }}
    onClick={event => { if (closeOnClick.current && event.target === event.currentTarget) onClose(); }}>
    {receipt ? <SaveReceipt receipt={receipt} onClose={onClose}/> : <div className="dialog-inner" hidden={!!feedback}>
      <header className="dialog-header">
        <h2 id={titleId} className={heading ? "sr-only" : ""}>{title}</h2>{heading}
        <button type="button" className="icon-btn" onClick={onClose} aria-label="Close"><X size={20}/></button>
      </header>
      <CompleteSheet value={complete}>{children}</CompleteSheet>
    </div>}
    {feedback}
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
type SelectProps = {
  options: SelectOption[]; name?: string; placeholder?: string; defaultValue?: string;
  value?: string; onChange?: (value: string) => void; required?: boolean; labelledBy?: string;
  autoSelectSingle?: boolean; capsules?: boolean;
};

export function Select({ options, name, placeholder, defaultValue, value, onChange, required, labelledBy, autoSelectSingle, capsules }: SelectProps) {
  const [saved, setSaved] = useState(defaultValue);
  const choices: SelectOption[] = placeholder ? [{value:"",label:placeholder}, ...options] : options;
  const requested = value ?? saved ?? (autoSelectSingle && options.length === 1 ? options[0].value : choices[0]?.value);
  const selected = choices.some(option => option.value === requested) ? requested! : "";
  function choose(next: string) {
    setSaved(next);
    onChange?.(next);
  }
  // Account and destination pickers keep a predictable width as records change.
  const radioOptions = required ? options : choices;
  const compact = capsules ?? (name && !["account", "target", "destination", "entry", "biller"].includes(name)
    && options.length > 0 && radioOptions.length <= 4 && radioOptions.every(option => option.label.length <= 20));
  if (compact) return <div className="option-capsules" data-count={radioOptions.length} role="radiogroup" aria-labelledby={labelledBy}>
    {radioOptions.map(choice =>
      <label key={choice.value}>
        <input type="radio" name={name} value={choice.value} checked={selected === choice.value}
          onChange={() => choose(choice.value)} required={required}/>
        <span>{choice.icon}{choice.label}</span>
      </label>)}
  </div>;
  return <Dropdown options={choices} name={name} placeholder={placeholder} value={selected}
    onChange={choose} required={required} labelledBy={labelledBy}/>;
}

const rowHeight = 44;
const popupChrome = 50;

function Dropdown({ options, name, placeholder, value, onChange, required, labelledBy }: SelectProps & {
  value: string; onChange: (value: string) => void;
}) {
  const id = useId();
  const trigger = useRef<HTMLButtonElement>(null);
  const popup = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const [invalid, setInvalid] = useState(false);
  const count = options.length;
  const index = Math.max(0, Math.min(active, count - 1));
  const current = options.find(option => option.value === value);
  const label = current?.label ?? placeholder ?? "Choose an option";

  useLayoutEffect(() => {
    if (!open) return;
    const button = trigger.current!;
    const panel = popup.current!;
    const viewport = window.visualViewport;
    function place() {
      const rect = button.getBoundingClientRect();
      const left = (viewport?.offsetLeft ?? 0) + 8;
      const top = (viewport?.offsetTop ?? 0) + 8;
      const right = left + (viewport?.width ?? window.innerWidth) - 16;
      const bottom = top + (viewport?.height ?? window.innerHeight) - 16;
      const below = bottom - rect.bottom - 5;
      const above = rect.top - top - 5;
      const limit = Math.min(5, Math.max(1, count));
      const rows = Math.max(1, Math.min(limit, Math.floor((Math.max(above, below) - popupChrome) / rowHeight)));
      const width = Math.min(rect.width < 132 ? 200 : rect.width, right - left);
      const height = Math.min(bottom - top, rows * rowHeight + popupChrome);
      const y = height > below && above > below ? rect.top - height - 5 : rect.bottom + 5;
      Object.assign(panel.style, {
        width: width + "px", maxHeight: height + "px",
        left: Math.max(left, Math.min(rect.left, right - width)) + "px",
        top: Math.max(top, Math.min(y, bottom - height)) + "px",
      });
    }
    function outside(event: PointerEvent) {
      if (!button.contains(event.target as Node) && !panel.contains(event.target as Node)) setOpen(false);
    }
    let frame = 0;
    function schedulePlacement() {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        place();
      });
    }
    function scroll(event: Event) {
      if (!panel.contains(event.target as Node)) schedulePlacement();
    }
    panel.showPopover();
    place();
    const observer = new ResizeObserver(schedulePlacement);
    observer.observe(button);
    document.addEventListener("pointerdown", outside);
    window.addEventListener("resize", schedulePlacement);
    document.addEventListener("scroll", scroll, true);
    viewport?.addEventListener("resize", schedulePlacement);
    viewport?.addEventListener("scroll", schedulePlacement);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      if (panel.matches(":popover-open")) panel.hidePopover();
      document.removeEventListener("pointerdown", outside);
      window.removeEventListener("resize", schedulePlacement);
      document.removeEventListener("scroll", scroll, true);
      viewport?.removeEventListener("resize", schedulePlacement);
      viewport?.removeEventListener("scroll", schedulePlacement);
    };
  }, [open, count]);

  useLayoutEffect(() => {
    if (!open) return;
    const list = document.getElementById(id);
    if (!list) return;
    const y = index * rowHeight;
    if (y < list.scrollTop) list.scrollTop = y;
    else if (y + rowHeight > list.scrollTop + list.clientHeight) list.scrollTop = y + rowHeight - list.clientHeight;
  }, [id, index, open]);

  function show() {
    setActive(Math.max(0, options.findIndex(option => option.value === value)));
    setOpen(true);
  }
  function close() {
    setOpen(false);
    trigger.current?.focus({preventScroll:true});
  }
  function choose(next: string) {
    onChange(next);
    setInvalid(false);
    close();
  }
  function keys(event: KeyboardEvent) {
    if (!open && ["ArrowDown", "ArrowUp"].includes(event.key)) { event.preventDefault(); show(); return; }
    if (!open) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
      return;
    }
    if (event.target !== trigger.current) return;
    const positions: Record<string, number> = { ArrowDown:index + 1, ArrowUp:index - 1, Home:0, End:count - 1 };
    if (event.key in positions) {
      event.preventDefault();
      setActive(Math.max(0, Math.min(count - 1, positions[event.key])));
    } else if ((event.key === "Enter" || event.key === " ") && options[index]) {
      event.preventDefault();
      choose(options[index].value);
    }
  }
  return <div className="select-control" onKeyDown={keys} onBlur={event => {
    if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setOpen(false);
  }}>
    <select className="sr-only" aria-hidden="true" tabIndex={-1} name={name} required={required} value={value}
      onChange={event => choose(event.target.value)} onInvalid={event => {event.preventDefault();setInvalid(true);trigger.current?.focus();}}>
      {!current && <option value=""/>}
      {options.map(option => <option key={option.value} value={option.value}>{option.label}</option>)}
    </select>
    <button ref={trigger} type="button" className="select-trigger" role="combobox" aria-expanded={open} aria-controls={id}
      aria-label={labelledBy ? undefined : placeholder ?? name ?? label} aria-labelledby={labelledBy}
      aria-activedescendant={open && count ? id + "-" + index : undefined} aria-invalid={invalid || undefined}
      aria-required={required || undefined} onClick={() => open ? close() : show()}>
      <span className="select-option-label">{current?.icon}<span>{label}</span></span><ChevronDown size={13}/>
    </button>
    <div ref={popup} popover="manual" data-glass="overlay" className="select-popup">
      <button type="button" className="close-options" onClick={close} aria-label="Close options"><X size={13}/></button>
      <div role="listbox" id={id} aria-labelledby={labelledBy} aria-label={labelledBy ? undefined : "Options"}>
        {open && options.map((option, offset) => <button type="button" role="option" tabIndex={-1} key={option.value} id={id + "-" + offset}
          aria-selected={option.value === value} data-active={offset === index} onMouseDown={event => event.preventDefault()}
          onClick={() => choose(option.value)}><span className="select-option-label">{option.icon}<span>{option.label}</span></span></button>)}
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
export function Action({ children, run, className = "button secondary", done, checked, confirmation, onSuccess }: {
  children: ReactNode; run: () => Promise<unknown>; onSuccess?: () => void;
  className?: string; checked?: boolean; done?: string; confirmation?: string;
}) {
  const { glass } = useFeedback();
  const { perform, overlay } = useSaveWave();
  const [state, setState] = useState<{ busy: boolean; error?: unknown; done?: boolean }>({ busy: false });
  return <span className="action-wrap">
    <button type="button" className={className} role={checked === undefined ? undefined : "switch"}
      aria-checked={checked} disabled={state.busy || !!overlay} aria-busy={state.busy} onClick={async event => {
        setState({ busy: true });
        try {
          const result = await perform(event.currentTarget, confirmation ?? done, run);
          setState({ busy: false, done: true });
          if (result !== "manual") onSuccess?.();
        } catch (error) {
          setState({ busy: false, error });
        }
      }}>
      {state.busy && !overlay ? <Skeleton shape="inline"/> :
        <>{checked !== undefined && <span className="toggle-track" aria-hidden="true"/>}{children}</>}
    </button>
    <ErrorNote error={state.error} />
    {!glass && state.done && done && <span className="inline-done" role="status"><Check size={14} />{done}</span>}
    {overlay}
  </span>;
}

export function requestKey() {
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), byte => byte.toString(16).padStart(2, "0")).join("");
}

export function Form({ children, run, submit = "Save", onSuccess, confirmation, receipt, disabled = false, className = "" }: {
  className?: string; disabled?: boolean; confirmation?: string; receipt?: ReceiptContext;
  children: ReactNode; run: (data: FormData, key: string) => Promise<unknown>; submit?: string; onSuccess?: () => void;
}) {
  const [state, setState] = useState<{ busy: boolean; error?: unknown }>({ busy: false });
  const { perform, overlay } = useSaveWave();
  const key = useRef<string | null>(null);
  async function handle(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (state.busy || disabled || !!overlay) return;
    const data = new FormData(event.currentTarget);
    setState({ busy: true });
    try {
      key.current ??= requestKey();
      const requestId = key.current;
      const button = event.currentTarget.querySelector<HTMLButtonElement>(".form-actions button[type=submit]")!;
      const result = await perform(button, confirmation, () => run(data, requestId), receipt);
      key.current = null;
      setState({ busy: false });
      if (result !== "manual") onSuccess?.();
    }
    catch (error) {
      if (error instanceof ApiError && error.status < 500) key.current = null;
      setState({ busy: false, error });
    }
  }
  return <form className={"form " + className} aria-busy={state.busy} onSubmit={handle}><div className="form-grid" inert={state.busy || !!overlay}>{children}</div><ErrorNote error={state.error} />
    <footer className="form-actions"><button type="submit" disabled={state.busy || disabled || !!overlay} className="button primary">{state.busy && !overlay ? <Skeleton shape="inline"/> : submit}</button></footer>
    {overlay}
  </form>;
}
export function Pager<T>({ data, page, setPage }: { data?: Page<T>; page: number; setPage: (page: number) => void }) {
  if (!data || (!data.next && !data.previous && page === 1)) return null;
  return <div className="pager"><button className="icon-btn" aria-label="Previous page" disabled={page <= 1} onClick={() => setPage(page - 1)}><ArrowLeft size={16} /></button>
    <span>Page {page}</span><button className="icon-btn" aria-label="Next page" disabled={!data.next} onClick={() => setPage(page + 1)}><ArrowRight size={16} /></button></div>;
}
export const str = (data: FormData, field: string) => String(data.get(field) ?? "").trim();
export const nullable = (data: FormData, field: string) => str(data, field) || null;
