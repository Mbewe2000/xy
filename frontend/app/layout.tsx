import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import "@fontsource/google-sans/400.css";
import "./styles.css";
import "./mobile.css";
import "./glass.css";
import "./card-designs.css";
import "./success-wave.css";

export const metadata: Metadata = {
  title: "Daybook — Personal planner",
  description: "Plan your money and your day in one place.",
};

export const viewport: Viewport = { width: "device-width", initialScale: 1, viewportFit: "cover" };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
