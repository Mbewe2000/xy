import { expect, test } from "@playwright/test";
import { press } from "../lib/calculator";

const enter = (keys: string) => [...keys].reduce(press, "");

test("keypad accepts up to nine whole digits and two decimal places", () => {
  const entries = [["1.234", "1.23"], ["007", "7"], [".5", "0.5"], ["1..5", "1.5"],
    ["12.50", "12.50"], ["1234567890.789", "123456789.78"]];
  for (const [keys, result] of entries) expect(enter(keys), keys).toBe(result);
  expect(press("12", "back")).toBe("1");
  expect(press("", "back")).toBe("");
});

test("keypad ignores arithmetic operators", () => {
  for (const key of "+-*/−×÷=") expect(press("12", key)).toBe("12");
});
