import type { NextRequest } from "next/server";

const backend = process.env.PLANNER_BACKEND_URL ?? "http://127.0.0.1:8000";
const passthrough = ["accept", "content-type", "cookie", "origin", "referer", "x-csrftoken", "idempotency-key",
  "x-email-verification-key", "x-password-reset-key"];

async function forward(request: NextRequest, context: { params: Promise<{ path: string[] }> }) {
  const { path } = await context.params;
  const [group, ...rest] = path;
  if (rest.some((segment) => !/^[a-zA-Z0-9._-]+$/.test(segment) || segment === "." || segment === "..")) {
    return new Response(null, { status: 404 });
  }
  const route = rest.map(encodeURIComponent).join("/");
  const headers = new Headers();
  for (const name of passthrough) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  let upstream: string;
  let body: ArrayBuffer | undefined;
  if (group === "v1" && route) {
    upstream = "/api/v1/" + route + "/";
  } else if (group === "auth" && route) {
    upstream = "/_allauth/" + route;
  } else {
    return new Response(null, { status: 404 });
  }
  if (!["GET", "HEAD"].includes(request.method)) {
    const length = Number(request.headers.get("content-length") ?? 0);
    if (length > 10 * 1024 * 1024) return Response.json({ detail: "File is too large." }, { status: 413 });
    body = await request.arrayBuffer();
    if (body.byteLength > 10 * 1024 * 1024) return Response.json({ detail: "File is too large." }, { status: 413 });
  }
  try {
    const response = await fetch(new URL(upstream + request.nextUrl.search, backend), {
      method: request.method, headers, body, cache: "no-store", redirect: "manual",
      signal: AbortSignal.timeout(90_000),
    });
    const outgoing = new Headers({ "Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff" });
    for (const name of ["content-type", "content-disposition", "location", "retry-after", "vary"]) {
      const value = response.headers.get(name);
      if (value) outgoing.set(name, value);
    }
    for (const cookie of response.headers.getSetCookie()) outgoing.append("Set-Cookie", cookie);
    return new Response(response.body, { status: response.status, headers: outgoing });
  } catch {
    return Response.json({ detail: "The planner server is unavailable. Try again shortly." }, { status: 502 });
  }
}

export { forward as GET, forward as HEAD, forward as POST, forward as PUT, forward as PATCH, forward as DELETE, forward as OPTIONS };
