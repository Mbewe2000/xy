import type { Metadata } from "next";
import type { ReactNode } from "react";
import "@fontsource-variable/inter";
import "@fontsource-variable/manrope";
import "./styles.css";

export const metadata: Metadata = {
  title: "Daybook — Personal planner",
  description: "Plan your money and your day in one place.",
};

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body>{children}</body></html>;
}
