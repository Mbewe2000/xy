import { cookies } from "next/headers";
import { Daybook } from "@/components/daybook";
import { cardDesigns } from "@/lib/card-designs";

export const dynamic = "force-dynamic";

const backend = process.env.PLANNER_BACKEND_URL ?? "http://127.0.0.1:8000";

// Render the existing workspace on a real reload. Never cache one user's data
// between requests or forward unrelated browser cookies to the API.
async function initialQueries(session: string, home: boolean) {
  const paths = ["/api/v1/me/"];
  if (home) paths.push("/api/v1/today/", "/api/v1/money/goals/?kind=standard", "/api/v1/money/loans/totals/");
  const rows = await Promise.all(paths.map(async path => {
    try {
      const response = await fetch(new URL(path, backend), {
        cache: "no-store", redirect: "error", headers: { cookie: "sessionid=" + encodeURIComponent(session) },
        signal: AbortSignal.timeout(3500),
      });
      return response.ok ? await response.json() : undefined;
    } catch {
      // The client retries any missing query with its usual error handling.
      return undefined;
    }
  }));
  if (!rows[0]?.id) return {};
  return Object.fromEntries(paths.flatMap((path, i) => rows[i] === undefined ? [] : [[path, rows[i]]]));
}

export default async function Page({ params }: { params: Promise<{ screen?: string[] }> }) {
  const jar = await cookies();
  const session = jar.get("sessionid")?.value;
  const [theme, design] = (jar.get("daybook-look")?.value ?? "").split(".");
  const initial = session ? await initialQueries(session, !(await params).screen?.length) : {};
  return <Daybook initial={initial} look={{
    theme: theme === "glass" ? "glass" : "normal",
    design: cardDesigns.find(value => value === design) ?? cardDesigns[0],
  }}/>;
}
