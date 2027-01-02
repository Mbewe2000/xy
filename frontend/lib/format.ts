export function dayKey(date: Date, timeZone = "Africa/Lusaka") {
  const parts = new Intl.DateTimeFormat("en", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" })
    .formatToParts(date);
  const stem = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return stem.year + "-" + stem.month + "-" + stem.day;
}

export function monthRange(month: string) {
  const from = month + "-01";
  const last = new Date(from + "T12:00:00Z");
  last.setUTCMonth(last.getUTCMonth() + 1, 0);
  return { from, to: last.toISOString().slice(0, 10) };
}

export function shiftDay(day: string, count: number) {
  const parsed = new Date(day + "T12:00:00Z");
  parsed.setUTCDate(parsed.getUTCDate() + count);
  return parsed.toISOString().slice(0, 10);
}

export const reportPresets = ["1D", "30D", "3M", "6M", "1Y", "Custom"] as const;
export type ReportPreset = typeof reportPresets[number];

/** The API includes both endpoints. Upcoming reports start at the anchor, others end there. */
export function reportRange(preset: Exclude<ReportPreset, "Custom">, anchor: string, upcoming = false) {
  if (preset === "1D") return { from: anchor, to: anchor };
  if (preset === "30D") return upcoming
    ? { from: anchor, to: shiftDay(anchor, 29) }
    : { from: shiftDay(anchor, -29), to: anchor };

  const months = { "3M": 3, "6M": 6, "1Y": 12 }[preset];
  const boundary = new Date(anchor + "T12:00:00Z");
  const day = boundary.getUTCDate();
  // Move to day one first so a 31st cannot overflow into the following month.
  boundary.setUTCMonth(boundary.getUTCMonth() + (upcoming ? months : -months), 1);
  const target = monthRange(boundary.toISOString().slice(0, 7));
  const last = Number(target.to.slice(-2));
  if (upcoming) return { from: anchor, to: shiftDay(target.from, Math.min(day - 1, last) - 1) };
  const atMonthEnd = anchor === monthRange(anchor.slice(0, 7)).to;
  return { from: shiftDay(target.from, atMonthEnd ? last : Math.min(day, last)), to: anchor };
}

// Reuse the small set of formats shared by every row in a list.
const dates = new Map<string, Intl.DateTimeFormat>();
const numbers = new Map<number, Intl.NumberFormat>();

export function niceDay(day: string, options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) {
  const key = JSON.stringify(options);
  let formatter = dates.get(key);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options });
    dates.set(key, formatter);
  }
  return formatter.format(new Date(day + "T12:00:00Z"));
}

export function dueLabel(day: string | null, today: string) {
  if (!day) return "No due date";
  if (day === today) return "Today";
  if (day === shiftDay(today, 1)) return "Tomorrow";
  return niceDay(day);
}

export function cash(value: number | string, currency = "ZMW", masked = false, digits = 2) {
  if (masked) return "••••••";
  const number = Number(value);
  let formatter = numbers.get(digits);
  if (!formatter) {
    formatter = new Intl.NumberFormat("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits });
    numbers.set(digits, formatter);
  }
  const formatted = formatter.format(Math.abs(number));
  return (number < 0 ? "−" : "") + (currency === "ZMW" ? "K " : currency + " ") + formatted;
}

export function human(value: string) {
  return value.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
}
