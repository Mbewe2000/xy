"use client";

import { CalendarDays, CircleCheck, Layers3, LockKeyhole, Wallet } from "lucide-react";
import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { ApiError, AUTH, write } from "@/lib/api";
import { Field, Form, str } from "./ui";

type Flow = "login" | "signup" | "forgot" | "verify" | "reset" | "mfa";

export function Brand() {
  return <div className="brand"><span className="brand-mark"><Layers3 size={21} strokeWidth={2.4} /></span><span>daybook<span className="brand-dot">.</span></span></div>;
}

function nextFlow(error: ApiError): Flow | null {
  if (error.status !== 401 || !error.data || typeof error.data !== "object") return null;
  const payload = error.data as { data?: { flows?: { id: string; is_pending?: boolean }[] } };
  const flows = payload.data?.flows ?? [];
  const pending = flows.find((entry) => entry.is_pending);
  if (pending?.id === "mfa_authenticate") return "mfa";
  if (pending?.id === "verify_email") return "verify";
  return null;
}

export function AuthScreen({ initialFlow, routeKey, onAuthenticated }: {
  initialFlow: Flow; routeKey?: string; onAuthenticated: () => Promise<boolean>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [flow, setFlow] = useState<Flow>(initialFlow);
  const [notice, setNotice] = useState("");

  async function finish() {
    const loggedIn = await onAuthenticated();
    if (loggedIn) { if (pathname !== "/") router.replace("/"); }
    else { setFlow("login"); setNotice("You can sign in now."); }
  }
  async function submit(data: FormData) {
    const identity = str(data, "identity");
    const password = String(data.get("password") ?? "");
    try {
      if (flow === "login") {
        await write(AUTH + "auth/login", { [identity.includes("@") ? "email" : "username"]: identity, password });
        await finish();
      } else if (flow === "signup") {
        await write(AUTH + "auth/signup", { username: str(data, "username"), email: str(data, "email"), password });
        setFlow("verify");
      } else if (flow === "forgot") {
        await write(AUTH + "auth/password/request", { email: str(data, "email") });
        setNotice("If that address is registered, a reset link is on its way.");
      } else if (flow === "verify") {
        await write(AUTH + "auth/email/verify", { key: routeKey ?? str(data, "key") });
        await finish();
      } else if (flow === "reset") {
        await write(AUTH + "auth/password/reset", { key: routeKey ?? str(data, "key"), password });
        setFlow("login"); setNotice("Password updated. Sign in with your new password.");
      } else {
        await write(AUTH + "auth/2fa/authenticate", { code: str(data, "key") });
        await finish();
      }
    } catch (error) {
      if (!(error instanceof ApiError)) throw error;
      const pending = nextFlow(error);
      if (pending) { setFlow(pending); return; }
      if (error.status === 401 && flow === "signup") { setFlow("verify"); return; }
      if (error.status === 401 && flow === "verify") { await finish(); return; }
      if (error.status === 401 && flow === "reset") { setFlow("login"); setNotice("Password updated. Sign in again."); return; }
      throw error;
    }
  }
  const title = {
    login: "Welcome back", signup: "Make a fresh start", forgot: "Reset your password",
    verify: "Verify your email", reset: "Choose a new password", mfa: "Two-factor verification",
  }[flow];
  const copy = {
    login: "Sign in to see your finances and plans.", signup: "Create your private Daybook account.",
    forgot: "Enter your email to request a password reset link.",
    verify: routeKey ? "Confirm your address to access Daybook." : "Open the verification link sent to your email, or paste its key below.",
    reset: "Choose a strong password for your account.", mfa: "Enter a code from your authenticator or use a recovery code.",
  }[flow];
  function change(value: Flow) { setFlow(value); setNotice(""); }

  return <div className="auth-layout">
    <section className="auth-main">
      <Link href="/" aria-label="Daybook home"><Brand /></Link>
      <div className="auth-form">
        <div className="auth-icon"><LockKeyhole size={22} /></div>
        <h1>{title}</h1><p className="muted">{copy}</p>
        {notice && <p className="notice" role="status">{notice}</p>}
        <Form key={flow} run={submit} submit={{ login: "Sign in", signup: "Create account", forgot: "Send reset link", verify: "Verify email", reset: "Update password", mfa: "Verify code" }[flow]}>
          {flow === "login" && <Field label="Email or username" wide><input name="identity" autoComplete="username" placeholder="you@example.com" required /></Field>}
          {flow === "signup" && <Field label="Username" wide><input name="username" autoComplete="username" required /></Field>}
          {["signup", "forgot"].includes(flow) && <Field label="Email address" wide><input name="email" type="email" autoComplete="email" required /></Field>}
          {["login", "signup", "reset"].includes(flow) && <Field label={flow === "reset" ? "New password" : "Password"} wide><input name="password" type="password" autoComplete={flow === "login" ? "current-password" : "new-password"} placeholder="Enter your password" required /></Field>}
          {((["verify", "reset"].includes(flow) && !routeKey) || flow === "mfa") && <Field label={flow === "mfa" ? "Verification code" : "Link key"} wide><input name="key" autoComplete="one-time-code" required /></Field>}
        </Form>
        <div className="auth-links">
          {flow === "login" ? <><button className="text-button" onClick={() => change("forgot")}>Forgot password?</button><button className="text-button" onClick={() => change("signup")}>Create an account</button></> :
            <button className="text-button" onClick={() => { if (routeKey) router.replace("/"); change("login"); }}>Back to sign in</button>}
        </div>
      </div>
      <div className="auth-footer">Personal finance &amp; planning</div>
    </section>
    <aside className="auth-story">
      <div className="auth-story-inner">
        <div className="auth-preview">
          <div className="row"><span className="auth-icon"><Wallet size={20} /></span> Safe to Spend</div>
          <div className="row"><span className="auth-icon"><CalendarDays size={20} /></span> Upcoming payments</div>
          <div className="row"><span className="auth-icon"><CircleCheck size={20} /></span> Tasks and projects</div>
        </div>
        <h2>A clearer view of your day.</h2>
        <p>See what you can spend, what’s coming up, and what needs your attention.</p>
      </div>
    </aside>
  </div>;
}
