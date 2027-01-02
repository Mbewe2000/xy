"use client";

import { createContext, useContext, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import { playWave, prepareWaves, type WavePass } from "@/lib/success-wave";
import { captureReceipt, SaveReceipt, type Receipt, type ReceiptContext } from "./success-receipt";
import type { Profile } from "@/lib/types";
import { Check } from "./icons";

type Feedback = {
  glass: boolean;
  currency: string;
  masked: boolean;
  notify: (message: string) => void;
};
const FeedbackContext = createContext<Feedback>({ glass: false, currency: "ZMW", masked: false, notify: () => {} });
export const useFeedback = () => useContext(FeedbackContext);

export function FeedbackProvider({ profile, children }: { profile: Profile; children: ReactNode }) {
  const { currency, privacy_mode: masked } = profile;
  const glass = profile.theme === "glass";
  const [notice, setNotice] = useState<{ message: string; id: number } | null>(null);
  const sequence = useRef(0);
  useEffect(() => { if (glass) prepareWaves(); }, [glass]);
  const feedback = useMemo(() => ({
    glass, currency, masked,
    notify: (message: string) => setNotice({ message, id: ++sequence.current }),
  }), [glass, currency, masked]);

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => setNotice(null), 3000);
    return () => clearTimeout(timer);
  }, [notice]);

  return <FeedbackContext value={feedback}>
    {children}
    {notice && (glass ? <GlassNotice key={notice.id} message={notice.message}/> :
      <div className="toast" data-glass="lens" role="status">{notice.message}</div>)}
  </FeedbackContext>;
}

// The card picker keeps its compact confirmation after it closes.
function GlassNotice({ message }: { message: string }) {
  const content = useRef<HTMLSpanElement>(null);
  return <div role="status" className="toast glass-notice">
    <span className="success-wave" data-direction="right">
      <span className="wave-content" ref={content}>
        <span className="wave-check" aria-hidden="true"><Check size={17}/></span>
        <span>{message}</span>
      </span>
      <WaveLight target={content}/>
    </span>
  </div>;
}

function WaveLight({ target, pass = "right", onFinish, hold, ready }: {
  target?: RefObject<HTMLElement | null>; pass?: WavePass; onFinish?: () => void; hold?: number; ready?: Promise<HTMLElement>;
}) {
  const vertical = pass === "sheet" || pass === "roundtrip";
  const id = useId();
  const crest = useRef<HTMLSpanElement>(null);
  const map = useRef<SVGFEImageElement>(null);
  useLayoutEffect(() => {
    const content = target?.current ?? crest.current?.closest(".payment-row")?.querySelector<HTMLElement>(".compact-row");
    if (content) return playWave(content, crest.current!, map.current, pass, onFinish, hold, ready);
    onFinish?.();
  }, [target, pass, onFinish, hold, ready]);

  return <>
    {!vertical && <svg aria-hidden="true" width="0" height="0" className="wave-filter">
      <defs>
        <filter id={id} filterUnits="userSpaceOnUse" x="0" y="0" colorInterpolationFilters="sRGB">
          <feFlood floodColor="#808080" result="neutral"/>
          <feImage ref={map} preserveAspectRatio="none" result="ripple"/>
          <feComposite in="ripple" in2="neutral" operator="over" result="field"/>
          <feDisplacementMap in="SourceGraphic" in2="field" scale={26}
            xChannelSelector="R" yChannelSelector="G"/>
        </filter>
      </defs>
    </svg>}
    <span className="wave-crest" ref={crest} aria-hidden="true" hidden/>
    <span className="wave-glints" aria-hidden="true"/>
  </>;
}

type Surface = {
  host: HTMLElement;
  target: RefObject<HTMLElement>;
  vertical: boolean;
  top: number;
  left: number;
  height: number;
};

function surfaceFor(button: HTMLElement): Surface {
  const container = button.closest("dialog") ??
    button.closest<HTMLElement>(".task-swipe,.payment-row,.form,.action-wrap") ?? button;
  const vertical = container.matches("dialog,.form");
  const content = container.querySelector<HTMLElement>(":scope > .dialog-inner,:scope > .form-grid,:scope > .compact-row,:scope > .task-tools") ?? button;
  return {
    host: container, target: { current: content }, vertical,
    top: container.scrollTop, left: container.scrollLeft, height: container.offsetHeight,
  };
}

export const CompleteSheet = createContext<((receipt: Receipt) => void) | null>(null);

const wait = (ms: number) => new Promise<void>(resolve => window.setTimeout(resolve, ms));

/** The hold has its own sweep. Releasing before the threshold unmounts it without posting. */
export function HoldWave({ duration }: { duration: number }) {
  return <span className="save-wave hold-wave" data-direction="right" aria-hidden="true">
    <WaveLight hold={duration}/>
  </span>;
}

type Wave = {
  surface: Surface; pass: WavePass; finish: () => void; message?: string;
  receipt?: Receipt; ready?: Promise<HTMLElement>; reveal?: (element: HTMLDivElement | null) => void;
};

export function useSaveWave() {
  const { glass, currency, masked } = useFeedback();
  const complete = useContext(CompleteSheet);
  const [wave, setWave] = useState<Wave | null>(null);
  const surface = wave?.surface;

  useLayoutEffect(() => {
    if (!surface || !complete) return;
    const form = surface.target.current;
    form.inert = true;
    surface.host.style.setProperty("--saving-height", surface.height + "px");
    return () => {
      form.inert = false;
      surface.host.style.removeProperty("--saving-height");
    };
  }, [surface, complete]);

  async function perform(button: HTMLElement, message: string | undefined, save: () => Promise<unknown>,
    context?: ReceiptContext) {
    if (!glass || !message) {
      await save();
      return;
    }
    const surface = surfaceFor(button);
    const animate = (pass: WavePass, ready?: Promise<HTMLElement>) =>
      new Promise<void>(finish => setWave({ surface, pass, finish, ready }));

    try {
      if (complete) {
        const receipt = captureReceipt(button, message, currency, masked, surface.height, context);
        let reveal!: (node: HTMLDivElement | null) => void;
        const ready = new Promise<HTMLElement>(resolve => {
          reveal = node => { if (node) resolve(node); };
        });
        const animation = animate("sheet", ready);
        await save();
        setWave(current => current && { ...current, receipt, reveal });
        await animation;
        complete(receipt);
        return "manual";
      }
      // A hold already traveled to the right. Leave it there until the API confirms.
      const payment = surface.host.matches(".payment-row");
      const pass = payment ? "left" : surface.vertical ? "roundtrip" : "right";
      if (payment) {
        await save();
        await animate(pass);
      } else {
        await Promise.all([animate(pass), save()]);
      }
      setWave(current => current && { ...current, message });
      await wait(400);
      setWave(null);
    } catch (error) {
      setWave(null);
      throw error;
    }
  }

  const overlay = wave && createPortal(
    <div className="save-wave" data-direction={wave.surface.vertical ? "up" : "right"} data-pass={wave.pass}
      data-complete={!!wave.message} style={{ top: wave.surface.top, left: wave.surface.left }}>
      {wave.receipt && <SaveReceipt receipt={wave.receipt} onMount={wave.reveal}/>}
      <WaveLight target={wave.surface.target} pass={wave.pass} onFinish={wave.finish} ready={wave.ready}/>
      {wave.message && <span className="wave-result" role="status">{wave.message}</span>}
    </div>, wave.surface.host);
  return { perform, overlay };
}
