import { expect, test } from "@playwright/test";
import { evaluate, fromNumber, hasOperation, press } from "../lib/calculator";

const enter = (keys: string, signed = false) => [...keys].reduce((expression, key) => press(expression, key, signed), "");

test("keypad calculates amounts to two decimals", () => {
  const sums: [string, number | null][] = [["143×2", 286], ["2+3×4", 14], ["9−2−3", 4], ["5−8", -3], ["10÷3", 3.33], ["10÷0", null],
    ["0.1+0.2", 0.3], ["1.1×1.15", 1.27], ["12.50", 12.5], ["5+", 5], ["", null], ["999999999×9", null]];
  for (const [keys, result] of sums) expect(evaluate(enter(keys)), keys).toBe(result);
  expect(evaluate(enter("−5", true))).toBe(-5);
});

test("keypad ignores keys that would make an invalid amount", () => {
  const entries: [string, string][] = [["1.234", "1.23"], ["007", "7"], [".5", "0.5"], ["1..5", "1.5"], ["5+×2", "5×2"], ["−5", "5"], ["1234567890", "123456789"]];
  for (const [keys, result] of entries) expect(enter(keys), keys).toBe(result);
  expect(press("12", "back")).toBe("1");
  expect(fromNumber(12.5)).toBe("12.5");
  expect(hasOperation(enter("−5", true))).toBe(false);
});
