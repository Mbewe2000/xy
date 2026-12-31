/** Keep the amount as typed so trailing zeros and a pending decimal point survive. */
export function press(amount: string, key: string): string {
  if (key === "back") return amount.slice(0, -1);
  if (key === ".") return amount.includes(".") ? amount : (amount || "0") + ".";
  if (!/^\d$/.test(key)) return amount;
  const [whole, fraction] = amount.split(".");
  if (fraction === undefined ? whole.length >= 9 : fraction.length >= 2) return amount;
  return amount === "0" ? key : amount + key;
}
