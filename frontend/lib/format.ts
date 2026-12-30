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

export function niceDay(day: string, options: Intl.DateTimeFormatOptions = { month: "short", day: "numeric" }) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", ...options }).format(new Date(day + "T12:00:00Z"));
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
  const formatted = new Intl.NumberFormat("en-GB", { minimumFractionDigits: digits, maximumFractionDigits: digits }).format(Math.abs(number));
  return (number < 0 ? "−" : "") + (currency === "ZMW" ? "K " : currency + " ") + formatted;
}

export function human(value: string) {
  return value.replaceAll("_", " ").replace(/^./, (letter) => letter.toUpperCase());
}
