import { expect, test, type Page } from "@playwright/test";

// These checks answer every API request themselves, so they need no account and change no data.
const day = new Date().toISOString().slice(0, 10);
const list = (results: unknown[] = []) => ({ results, count: results.length, next: null, previous: null });
const account = { id: "a1", name: "Main bank", type: "bank", balance: "4200.00", opening_balance: "0", opening_date: day, closed_on: null, provider: null, custom_provider: "", subtype: "" };
const tasks = Array.from({ length: 30 }, (_, index) => ({ id: "t" + index, title: "Task number " + index, due: day, priority: 0, position: index,
  project_id: null, completed_at: null, parent: null, frequency: "once", interval: 1, repeat_until: null }));
const safe = { account_id: "a1", date: day, start: day, end: day, days_left: 9, balance: "4200", committed: "500", available: "3700", daily_amount: "411.11",
  shortfall: "0", protected_savings: "0", spent_today: "20", deductions: [], reserves: [], warnings: [] };
const totals = { earned_income: "9000", expenses: "2500", refunds: "0", loan_movements: "0", adjustments: "0", net_change: "6500" };

const posts: { path: string; body: Record<string, unknown> }[] = [];
test.beforeEach(() => { posts.length = 0; });
async function openPlanner(page: Page, path = "/", overrides: Record<string, unknown> = {}) {
  const profile = { id: "u1", username: "tester", email: "tester@example.com", first_name: "Test", last_name: "", timezone: "UTC", currency: "USD",
    cycle_start: 1, week_start: 0, privacy_mode: false, theme: "dark", reminders_enabled: false };
  const documents: string[] = [];
  page.on("request", (request) => {
    if (request.isNavigationRequest() || request.url().includes("_rsc=")) documents.push(request.url());
  });
  await page.route("**/api/**", async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/api\/(v1|auth\/browser\/v1)\//, "").replace(/\/$/, "");
    if (request.method() === "POST") posts.push({ path, body: request.postDataJSON() });
    if (path === "me" && request.method() === "PATCH") Object.assign(profile, request.postDataJSON());
    const replies: Record<string, unknown> = {
      me: profile, csrf: { token: "test" }, today: { date: day, timezone: "UTC", tasks: tasks.slice(0, 3).map((task) => ({ ...task, type: "task", label: task.title, original_due: day })), priorities: [],
        commitments: [{ id: "o1", type: "occurrence", label: "Internet", account_id: "a1", due: day, amount: "-60.00" }], safe_to_spend: safe },
      tasks: list(tasks), calendar: { items: [{ id: "o1", type: "occurrence", label: "Internet", due: day, amount: "-60.00" }, { id: "e1", type: "event", label: "Dentist", due: day }] }, "money/accounts": list([account, { ...account, id: "a2", name: "Mobile wallet", type: "mobile_money", balance: "310.50" }, { ...account, id: "a3", name: "Cash", type: "cash", balance: "85.00" }]), "money/safe-to-spend": safe,
      "money/accounts/a1/forecast": { posted_balance: "4200", first_shortfall: null, next_payday: null, timeline: [] },
      "reports/cash-flow": { totals, series: [], categories: { expenses: [{ id: "c1", label: "Food", amount: "2500" }], income: [] } },
      "reports/budget-actual": { series: [] }, "reports/upcoming": { items: [] }, "reports/savings": { series: [] },
      "money/transactions": list([{ id: "x1", account: "a1", date: day, amount: "-60.00", kind: "expense", category: "c1", payee: "Internet" },
        { id: "x2", account: "a2", date: day, amount: "2000.00", kind: "income", category: null, payee: "Salary" }]),
      "money/categories": list([{ id: "c1", name: "Food", parent: null }]),
      projects: list([{ id: "p1", title: "Move house", description: "", deadline: null, status: "active", tasks_total: 5, tasks_completed: 2, next_due: null }]),
      ...overrides,
    };
    await route.fulfill({ json: replies[path] ?? tasks.find((task) => path === "tasks/" + task.id) ?? (path === "projects/p1" ? (replies.projects as { results: unknown[] }).results[0] : undefined) ?? list() });
  });
  await page.goto(path);
  await expect(dock(page)).toBeVisible();
  return documents;
}
const dock = (page: Page) => page.getByRole("navigation", { name: "Main navigation" });
const tab = (page: Page, name: string) => dock(page).getByRole("link", { name });
const title = (page: Page, name: string | RegExp) => page.getByRole("heading", { level: 1, name });

test("dock switches tabs in place and keeps each tab's state", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => { if (message.type() === "error") errors.push(message.text()); });
  const documents = await openPlanner(page);
  await expect(dock(page).getByRole("link")).toHaveCount(4);
  await expect(tab(page, "Money")).toHaveAttribute("href", "/money");
  await expect(dock(page)).toHaveText("");
  await expect(page.getByRole("banner")).toHaveCount(0);
  const loaded = documents.length;
  await tab(page, "Analytics").click();
  await expect(title(page, "Cash flow")).toBeVisible();
  await expect(tab(page, "Analytics")).toHaveAttribute("aria-current", "page");
  await tab(page, "Settings").click();
  await expect(title(page, "Settings")).toBeVisible();
  await tab(page, "Home").click();
  await expect(title(page, /Test/)).toBeVisible();
  expect(documents.length).toBe(loaded);
  expect(errors).toEqual([]);
});

test("Home holds settings, privacy and the add menu", async ({ page }) => {
  await openPlanner(page);
  await expect(page.getByRole("button", { name: "Search" })).toHaveCount(0);
  await page.getByRole("button", { name: "Hide amounts" }).click();
  await expect(page.getByRole("button", { name: "Show amounts" })).toBeVisible();
  await page.getByRole("button", { name: "Add new" }).click();
  await page.getByRole("button", { name: "Expense", exact: true }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();

  await tab(page, "Settings").click();
  await expect(title(page, "Settings")).toBeVisible();
  await expect(tab(page, "Home")).toHaveAttribute("aria-current", "page");
  await expect(page.getByRole("button", { name: "Sign out", exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Data & downloads" }).click();
  await expect(page).toHaveURL(/tab=data/);
  await tab(page, "Home").click();
  await expect(title(page, /Test/)).toBeVisible();
});

test("addresses open the matching tab", async ({ page }) => {
  await openPlanner(page, "/money/loans");
  await expect(page.getByRole("heading", { name: "Loan balances" })).toBeVisible();
  await page.goto("/calendar");
  await expect(page.getByRole("button", { name: "Next month" })).toBeVisible();
  await expect(tab(page, "Money")).toHaveAttribute("aria-current", "page");
  await page.goto("/reports");
  await expect(page.getByRole("heading", { name: "Cash flow" })).toBeVisible();
  await page.goto("/tasks?focus=t5");
  await expect(page.getByRole("dialog", { name: "Task number 5" })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/tasks$/);
  await page.goto("/settings?tab=api");
  await expect(title(page, "Settings")).toBeVisible();
});

test("a section that fails leaves the others working", async ({ page }) => {
  await openPlanner(page, "/", { "reports/cash-flow": {} });
  await expect(page.getByText("Safe to Spend", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Reports", exact: true }).click();
  await expect(page.getByText("This section couldn’t be displayed.")).toBeVisible();
  await tab(page, "Home").click();
  await expect(title(page, /Test/)).toBeVisible();
});

test("dock indicator moves to the selected tab and icons glow on hover", async ({ page }) => {
  await openPlanner(page);
  const offset = (name: string) => tab(page, name).evaluate((link) =>
    Math.abs(link.getBoundingClientRect().x - document.querySelector(".dock-indicator")!.getBoundingClientRect().x));
  await expect.poll(() => offset("Home")).toBeLessThan(1);
  await tab(page, "Analytics").click();
  await expect.poll(() => offset("Analytics")).toBeLessThan(1);
  await tab(page, "Settings").hover();
  await expect(tab(page, "Settings").locator("svg")).toHaveCSS("filter", /drop-shadow/);
  await expect(tab(page, "Settings")).toHaveCSS("background-color", "rgba(0, 0, 0, 0)");
  await page.waitForTimeout(300);
  await page.screenshot({ path: "output/dock-hover.png", clip: { x: 440, y: 600, width: 400, height: 120 } });
});

test("phone keypad records an expense", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPlanner(page);
  await page.getByRole("button", { name: "Expense", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toHaveAccessibleName("Add expense");
  await expect(sheet.getByRole("group", { name: "Entry type" })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Continue" })).toBeDisabled();
  for (const key of ["1", "4", "3", "Multiply", "2"]) await sheet.getByRole("button", { name: key, exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "output/phone-numpad.png" });
  await sheet.getByRole("button", { name: "= 286.00" }).click();
  await page.keyboard.type(".5");
  await expect(sheet.getByRole("status", { name: "Amount" })).toContainText("286.5");
  await sheet.getByRole("button", { name: "Continue" }).click();
  await sheet.getByLabel("Payee").fill("Market");
  await sheet.getByRole("combobox", { name: "Category" }).click();
  await sheet.getByRole("option", { name: "Food" }).click();
  await page.screenshot({ path: "output/phone-details.png" });
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Expense saved")).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "output/phone-saved.png" });
  expect(posts.find((post) => post.path === "money/transactions")?.body).toMatchObject({ kind: "expense", account: "a1", amount: "286.50", payee: "Market", category: "c1" });
  await page.getByText("Tap anywhere to close").click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("phone transfer records the selected destination", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPlanner(page, "/", {
    "money/goals": list([
      { id: "g1", name: "Emergency fund", kind: "savings", target: "500", progress: { funded: "100", remaining: "400" } },
      { id: "g2", name: "Desk project", kind: "project", target: "350", progress: { funded: "0", remaining: "350" } },
    ]),
    "money/loans": list([{ id: "l1", counterparty: "Family loan", direction: "i_owe", remaining: "80" }]),
    "money/occurrences": list([{ id: "o1", name: "Internet bill", status: "open", kind: "bill", due: day, remaining: "60" }]),
  });
  const cases = [
    { type: "Another account", field: "To account", target: /^Mobile wallet$/, submit: "Record transfer",
      path: "money/transactions/transfer", body: { source: "a1", destination: "a2", date: day } },
    { type: "Savings goal", field: "Savings goal", target: /^Emergency fund$/, submit: "Fund savings",
      path: "money/allocations", body: { account: "a1", goal: "g1" } },
    { type: "Savings project", field: "Savings project", target: /^Desk project$/, submit: "Fund savings",
      path: "money/allocations", body: { account: "a1", goal: "g2", destination: "a2" }, move: true },
    { type: "Loan repayment", field: "Loan repayment", target: /^Family loan/, submit: "Record payment",
      path: "money/settlements", body: { account: "a1", loan: "l1", date: day } },
    { type: "Bill or subscription payment", field: "Bill or subscription payment", target: /^Internet bill/, submit: "Record payment",
      path: "money/settlements", body: { account: "a1", occurrence: "o1", date: day } },
  ];
  for (const destination of cases) {
    await page.getByRole("button", { name: "Transfer", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Record transfer", exact: true });
    await expect(sheet.getByRole("group", { name: "Entry type" })).toHaveCount(0);
    await sheet.getByRole("button", { name: "2", exact: true }).click();
    await sheet.getByRole("button", { name: "5", exact: true }).click();
    await sheet.getByRole("button", { name: "Continue" }).click();
    await sheet.getByRole("combobox", { name: "Transfer to", exact: true }).click();
    await sheet.getByRole("option", { name: destination.type, exact: true }).click();
    await sheet.getByRole("combobox", { name: destination.field, exact: true }).click();
    await sheet.getByRole("option", { name: destination.target }).click();
    if (destination.move) {
      await sheet.getByRole("combobox", { name: "Move to account (optional)", exact: true }).click();
      await sheet.getByRole("option", { name: "Mobile wallet", exact: true }).click();
    }
    await sheet.getByRole("button", { name: destination.submit, exact: true }).click();
    await expect(page.getByText("Tap anywhere to close")).toBeVisible();
    expect(posts.at(-1)).toEqual({ path: destination.path, body: { ...destination.body, amount: "25.00" } });
    await page.getByText("Tap anywhere to close").click();
  }
});

test("phone sheets drag closed and other amounts use the keypad", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPlanner(page);
  await page.getByRole("button", { name: "Add new" }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "output/phone-add.png" });
  await page.getByRole("button", { name: "Loan", exact: true }).click();
  await page.getByLabel("Principal").click();
  const keypad = page.getByRole("dialog", { name: "Principal" });
  for (const key of ["9", "0"]) await keypad.getByRole("button", { name: key, exact: true }).click();
  await keypad.getByRole("button", { name: "Done" }).click();
  await expect(page.getByLabel("Principal")).toHaveValue("90.00");
  await page.waitForTimeout(500);
  const box = (await page.getByRole("dialog").locator(".dialog-header").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 220, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("swiping sideways changes tab on phones", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPlanner(page);
  const swipe = (from: number, to: number, y: number) => page.evaluate(([from, to, y]) => {
    const target = document.elementFromPoint(from, y)!;
    const touch = (x: number) => new Touch({ identifier: 1, target, clientX: x, clientY: y });
    target.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [touch(from)], changedTouches: [touch(from)] }));
    target.dispatchEvent(new TouchEvent("touchend", { bubbles: true, touches: [], changedTouches: [touch(to)] }));
  }, [from, to, y]);
  await swipe(300, 100, 500);
  await expect(tab(page, "Home")).toHaveAttribute("aria-current", "page");
  // The account cards scroll sideways themselves, so a swipe there stays on the tab.
  await swipe(300, 100, 170);
  await page.waitForTimeout(300);
  await expect(tab(page, "Home")).toHaveAttribute("aria-current", "page");
  await swipe(100, 300, 600);
  await expect(tab(page, "Home")).toHaveAttribute("aria-current", "page");
  await page.evaluate(() => document.querySelector(".workspace")!.setAttribute("data-theme", "light"));
  await page.waitForTimeout(500);
  await page.screenshot({ path: "output/phone-light.png" });
  await page.evaluate(() => history.pushState(null, "", "/money/goals"));
  await expect(page.getByRole("link", { name: "Savings goals" })).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: "output/phone-goals.png" });
});

test("the card stack on Home spreads out into the projects", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const project = { description: "", deadline: null, status: "active", tasks_total: 5, tasks_completed: 2, next_due: null };
  await openPlanner(page, "/", { projects: list(["Move house", "Learn Spanish", "Garden", "Website"].map((title, index) => ({ ...project, id: "p" + index, title }))) });
  await expect(page.locator(".circle-item").first()).toBeAttached();
  await page.waitForTimeout(1200);
  const stack = (await page.locator(".card-stack i").first().boundingBox())!;
  // Freeze the spread at its start, middle, and end to compare positions.
  await page.evaluate(() => {
    const animate = Element.prototype.animate;
    Element.prototype.animate = function (...args) { const run = animate.apply(this, args); run.pause(); return run; };
  });
  const seek = (time: number) => page.evaluate((time) => document.getAnimations().forEach((run) => { if (!(run instanceof CSSAnimation) && !(run instanceof CSSTransition)) run.currentTime = time; }), time);
  await page.getByRole("link", { name: "Open your projects" }).click();
  await expect(page).toHaveURL(/\/tasks\/projects$/);
  const card = page.locator(".project-card").first();
  await expect(card).toBeAttached();
  await page.waitForTimeout(700);
  const start = (await card.boundingBox())!;
  expect(Math.abs(start.x - stack.x)).toBeLessThan(2);
  expect(Math.abs(start.y - stack.y)).toBeLessThan(2);
  await page.screenshot({ path: "output/cards-0.png" });
  await seek(110);
  await page.screenshot({ path: "output/cards-1.png" });
  await seek(2000);
  await expect.poll(async () => (await card.boundingBox())!.x).toBe(16);
  await page.screenshot({ path: "output/cards-2.png" });
  await page.evaluate(() => {
    const target = document.querySelector(".project-card")!;
    const touch = (x: number) => new Touch({ identifier: 1, target, clientX: x, clientY: 400 });
    target.dispatchEvent(new TouchEvent("touchstart", { bubbles: true, touches: [touch(100)], changedTouches: [touch(100)] }));
    target.dispatchEvent(new TouchEvent("touchend", { bubbles: true, touches: [], changedTouches: [touch(300)] }));
  });
  await expect(tab(page, "Home")).toHaveAttribute("aria-current", "page");
  await expect(page.locator(".main")).toHaveAttribute("style", /--dir:\s*-1/);
});

const screens = [["home", "/"], ["reports", "/reports"], ["money", "/money"], ["transactions", "/money/transactions"], ["calendar", "/money/calendar"],
  ["tasks", "/tasks"], ["projects", "/tasks/projects"], ["project", "/tasks/projects/p1"], ["settings", "/settings"]];
for (const [name, width, height] of [["desktop", 1440, 900], ["mobile", 375, 780]] as const) {
  test("screens fit on " + name, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await openPlanner(page);
    for (const [label, path] of screens) {
      await page.evaluate((path) => history.pushState(null, "", path), path);
      await expect(page.locator("main h1:visible"), label).toBeVisible();
      await page.waitForTimeout(500);
      expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth), label).toBe(false);
      await page.screenshot({ path: `output/${name}-${label}.png` });
    }
  });
}
