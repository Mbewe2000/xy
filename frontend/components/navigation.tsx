"use client";

import { type AnchorHTMLAttributes, useEffect, useRef } from "react";
import { navigate } from "@/lib/navigation";
import { ChartPie, House, Settings } from "./icons";

export function AppLink({ href, onClick, inPlace, ...props }: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; inPlace?: boolean }) {
  const link = useRef<HTMLAnchorElement>(null);
  const current = Boolean(inPlace && props["aria-current"]);
  useEffect(() => {
    const anchor = link.current;
    const strip = anchor?.parentElement;
    if (current && anchor && strip) {
      strip.scrollTo({ left: anchor.offsetLeft - strip.offsetLeft - (strip.clientWidth - anchor.offsetWidth) / 2, behavior: "smooth" });
    }
  }, [current]);
  return <a {...props} ref={link} href={href} onClick={(event) => {
    onClick?.(event);
    if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    navigate(href, false, inPlace);
  }} />;
}

export const dockTabs = [
  { id: "analytics", path: "/reports", name: "Analytics", icon: ChartPie },
  { id: "home", path: "/", name: "Home", icon: House },
  { id: "settings", path: "/settings", name: "Settings", icon: Settings },
] as const;
export type DockTab = typeof dockTabs[number];

export function Dock({ activeIndex, hrefFor }: {
  activeIndex: number;
  hrefFor: (tab: DockTab) => string;
}) {
  return <nav className="dock" data-glass="lens" aria-label="Main navigation">
    {activeIndex >= 0 && <span className="dock-indicator" aria-hidden="true"
      style={{ transform: `translateX(${activeIndex * 100}%)` }}><i/></span>}
    {dockTabs.map((tab, index) => (
      <AppLink key={tab.id} href={hrefFor(tab)} aria-label={tab.name} aria-current={index === activeIndex ? "page" : undefined}>
        <tab.icon size={20}/>
      </AppLink>
    ))}
  </nav>;
}

export function SectionLinks({ label, links, current, hrefFor, inPlace }: {
  label: string;
  links: readonly (readonly [string, string])[];
  current: string;
  hrefFor: (key: string) => string;
  inPlace?: boolean;
}) {
  return <nav className="segments" data-glass="lens" aria-label={label}>
    {links.map(([key, name]) => (
      <AppLink key={key} href={hrefFor(key)} inPlace={inPlace} aria-current={key === current ? "page" : undefined}>
        {name}
      </AppLink>
    ))}
  </nav>;
}
