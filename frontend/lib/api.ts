import { useQuery, useQueryClient } from "@tanstack/react-query";

export const API = "/api/v1/";
export const AUTH = "/api/auth/browser/v1/";

export class ApiError extends Error {
  constructor(public status: number, public data: unknown) {
    super(errorMessage(data) || ("Request failed (" + status + ")"));
  }
}

function errorMessage(data: unknown): string {
  if (typeof data === "string" && !data.trimStart().startsWith("<")) return data;
  if (Array.isArray(data)) return data.map(errorMessage).filter(Boolean).join(" ");
  if (typeof data !== "object" || data === null) return "";
  const values = data as Record<string, unknown>;
  if (typeof values.message === "string") return values.message;
  if (values.detail) return errorMessage(values.detail);
  if (values.errors) return errorMessage(values.errors);
  return Object.entries(values).filter(([key]) => !["status", "data", "meta"].includes(key)).map(([key, value]) => {
    const message = errorMessage(value);
    return message && (key === "non_field_errors" ? message : key.replaceAll("_", " ") + " — " + message);
  }).filter(Boolean).join(" ");
}

async function decode<T>(response: Response): Promise<T> {
  if (response.status === 204) return undefined as T;
  const content = response.headers.get("content-type") ?? "";
  const body = content.includes("json") ? await response.json() : await response.text();
  if (!response.ok) throw new ApiError(response.status, body);
  return body as T;
}

export async function read<T>(path: string, signal?: AbortSignal) {
  if (signal) {
    // Let subscriptions settle before starting a GET that a rapid remount
    // or tab change has already cancelled. Writes always start immediately.
    await Promise.resolve();
    signal.throwIfAborted();
  }
  return decode<T>(await fetch(path, { cache: "no-store", signal }));
}

export interface WriteOptions { method?: string; key?: string; }

let csrfToken: Promise<string> | undefined;

function getCsrfToken() {
  csrfToken ??= read<{ token: string }>(API + "csrf/").then(({ token }) => token).catch((error) => {
    csrfToken = undefined;
    throw error;
  });
  return csrfToken;
}

// Start the same token request used by write while the user is filling a form.
export function prepareWrite() {
  if (!csrfToken) void getCsrfToken().catch(() => { /* A submit will retry. */ });
}

export async function write<T = unknown>(path: string, values?: Record<string, unknown> | FormData, options: WriteOptions = {}) {
  const token = await getCsrfToken();
  const headers = new Headers({ "X-CSRFToken": token });
  if (options.key) headers.set("Idempotency-Key", options.key);
  if (values && !(values instanceof FormData)) headers.set("Content-Type", "application/json");
  const body = values instanceof FormData ? values : values ? JSON.stringify(values) : undefined;
  try {
    const response = await fetch(path, { method: options.method ?? "POST", headers, body, cache: "no-store" });
    if (response.status === 403) csrfToken = undefined;
    return await decode<T>(response);
  } finally {
    if (path.startsWith(AUTH) || path === API + "me/delete/") {
      csrfToken = undefined;
    }
  }
}

export function useApi<T>(url: string | null, refetchInterval?: number) {
  return useQuery({
    queryKey: ["planner", url], enabled: !!url, refetchInterval,
    queryFn: ({ signal }) => read<T>(url!, signal),
  });
}

export function useCollection<T, Extra extends object = object>(path: string | null, refetchInterval?: number) {
  return useQuery({
    queryKey: ["planner", path, "collection"], enabled: !!path, refetchInterval,
    queryFn: async ({ signal }) => {
      const first = await read<Page<T> & Extra>(path!, signal);
      const results = [...first.results];
      const endpoint = path!.split("?")[0];
      let next = first.next;
      while (next) {
        const query = new URL(next, window.location.origin).search;
        const page = await read<Page<T>>(endpoint + query, signal);
        results.push(...page.results);
        next = page.next;
      }
      return { ...first, results };
    },
  });
}

// An entry affects balances and reports, but cannot change profile or task data.
// Transfers and settlements can also change loans, goals and scheduled payments.
function affectedByEntry(path: unknown, settlement: boolean) {
  if (typeof path !== "string" || !path.startsWith(API)) return false;
  const [section, resource] = path.slice(API.length).split("/");
  if (section !== "money") return ["today", "calendar", "reports", "reviews", "search"].includes(section);
  return settlement || ["accounts", "transactions", "safe-to-spend", "payment-matches", "presets", "budgets"].includes(resource);
}

export function useRefresh(scope: "all" | "entry" | "settlement" = "all") {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({
      queryKey: ["planner"],
      predicate: scope === "all" ? undefined : query => affectedByEntry(query.queryKey[1], scope === "settlement"),
    });
  };
}

export function url(path: string, params: Record<string, string | null | undefined> = {}) {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) if (value) query.set(key, value);
  return API + path + (query.size ? "?" + query : "");
}

export interface Page<T> { results: T[]; count: number; next: string | null; previous: string | null; }

export async function download(path: string, filename: string) {
  const response = await fetch(path, { cache: "no-store" });
  if (!response.ok) return decode(response);
  const address = URL.createObjectURL(await response.blob());
  const link = document.createElement("a");
  link.href = address;
  link.download = filename;
  link.click();
  setTimeout(() => URL.revokeObjectURL(address), 1000);
}
