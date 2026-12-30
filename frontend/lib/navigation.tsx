"use client";

import { type AnchorHTMLAttributes, createContext, useContext, useEffect, useRef, useState } from "react";

/** The address a tab is showing. Hidden tabs keep their own while another tab owns the browser URL. */
export type Place = { path: string; query: string };
export const PlaceContext = createContext<Place>({ path: "/", query: "" });

/** Changes the URL without asking the server for a page, so mounted tabs keep their state. */
let keepScroll = false;
/** True once after a link that switches a section in place, so the page doesn't jump to the top. */
export function takeKeepScroll() { const keep = keepScroll; keepScroll = false; return keep; }

/** Where Home's card stack was when it was tapped, so the project cards can spread out from it. */
let stack: DOMRect[] | null = null;
export function leaveStack(element: Element) { stack = [...element.children].map((card) => card.getBoundingClientRect()); }
export function takeStack() { const from = stack; stack = null; return from; }

export function navigate(href: string, replace = false, inPlace = false) {
  const target = new URL(href, window.location.href);
  const next = target.pathname + target.search;
  if (next === window.location.pathname + window.location.search) { window.scrollTo(0, 0); return; }
  keepScroll = inPlace && target.pathname !== window.location.pathname;
  window.history[replace ? "replaceState" : "pushState"](null, "", next);
}

export function AppLink({ href, onClick, inPlace, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; inPlace?: boolean }) {
  const link = useRef<HTMLAnchorElement>(null);
  const current = Boolean(inPlace && props["aria-current"]);
  useEffect(() => {
    const strip = link.current?.parentElement;
    if (current && strip) strip.scrollTo({ left: link.current!.offsetLeft - strip.offsetLeft - (strip.clientWidth - link.current!.offsetWidth) / 2, behavior: "smooth" });
  }, [current]);
  return <a {...props} ref={link} href={href} onClick={(event) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href, false, inPlace);
  }} />;
}

export function usePlaceParam(name: string) {
  return new URLSearchParams(useContext(PlaceContext).query).get(name);
}

/** The open record in a list, opened by a ?focus= link. Closing it clears the link so it can be followed again. */
export function useFocusedRecord() {
  const { path, query } = useContext(PlaceContext);
  const focus = usePlaceParam("focus");
  const [selected, setSelected] = useState<string | null>(focus);
  useEffect(() => { if (focus) setSelected(focus); }, [focus]);
  function select(id: string | null) {
    setSelected(id);
    if (!id && focus) {
      const params = new URLSearchParams(query);
      params.delete("focus");
      navigate(path + (params.size ? "?" + params : ""), true);
    }
  }
  return { focus, selected, select };
}
