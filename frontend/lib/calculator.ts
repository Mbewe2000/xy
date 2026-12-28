/** Rules for the amount keypad. An expression is digits and the four signs below, such as "143×2". */
export const OPERATORS = ["+", "−", "×", "÷"] as const;
const LIMIT = 999_999_999.99;
const endsWithOperator = (expression: string) => /[+−×÷]$/.test(expression);

export function press(expression: string, key: string, signed = false): string {
  if (key === "back") return expression.slice(0, -1);
  if ((OPERATORS as readonly string[]).includes(key)) {
    if (!expression || expression === "−") return signed && key === "−" ? "−" : expression;
    return (endsWithOperator(expression) ? expression.slice(0, -1) : expression.replace(/\.$/, "")) + key;
  }
  const number = expression.match(/[\d.]*$/)![0];
  if (key === ".") return number.includes(".") ? expression : expression + (number ? "." : "0.");
  const [whole, decimals] = number.split(".");
  if (decimals === undefined ? whole.length >= 9 : decimals.length >= 2) return expression;
  return number === "0" ? expression.slice(0, -1) + key : expression + key;
}

/** Returns the result to two decimals, or null when there is nothing valid to calculate yet. */
export function evaluate(expression: string): number | null {
  const negative = expression.startsWith("−");
  const tokens = (negative ? expression.slice(1) : expression).replace(/[+−×÷]$/, "").match(/[\d.]+|[+−×÷]/g);
  if (!tokens) return null;
  const terms = [Number(tokens[0]) * (negative ? -1 : 1)];
  for (let index = 1; index < tokens.length; index += 2) {
    const value = Number(tokens[index + 1]);
    if (tokens[index] === "×") terms[terms.length - 1] *= value;
    else if (tokens[index] === "÷") terms[terms.length - 1] /= value;
    else terms.push(tokens[index] === "−" ? -value : value);
  }
  const total = terms.reduce((sum, term) => sum + term, 0);
  if (!Number.isFinite(total) || Math.abs(total) > LIMIT) return null;
  return (Math.sign(total) * Math.round(Number((Math.abs(total) * 100).toPrecision(13)))) / 100;
}

export const hasOperation = (expression: string) => /.[+−×÷]\d/.test(expression);
export const fromNumber = (value: number) => (value < 0 ? "−" : "") + (value ? String(Math.abs(value)) : "");
