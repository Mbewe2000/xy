import { expect, test, type Page } from "@playwright/test";

// These checks answer every API request themselves, so they need no account and change no data.
const day = new Date().toISOString().slice(0, 10);
const list = (results: unknown[] = []) => ({ results, count: results.length, next: null, previous: null });
const account = { id: "a1", name: "Main bank", type: "bank", balance: "4200.00", opening_balance: "0", opening_date: day, closed_on: null, provider: null, custom_provider: "", subtype: "" };
const tasks = Array.from({ length: 30 }, (_, index) => ({ id: "t" + index, title: "Task number " + index, due: day, priority: 0, position: index,
  project_id: null, completed_at: null, parent: null, frequency: "once", interval: 1, repeat_until: null }));
const safe = { account_id: "a1", date: day, start: day, end: day, days_left: 9, balance: "4200", committed: "500", available: "3700", daily_amount: "411.11",
  overdue_amount: "0", upcoming_amount: "500", after_payments: "3700",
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
  await expect(dock(page).getByRole("link")).toHaveCount(3);
  await expect(tab(page, "Money")).toHaveCount(0);
  await expect(dock(page)).toHaveText("");
  await expect(page.getByRole("banner")).toHaveCount(0);
  const loaded = documents.length;
  await tab(page, "Analytics").click();
  await expect(title(page, "Analytics")).toBeVisible();
  await expect(tab(page, "Analytics")).toHaveAttribute("aria-current", "page");
  await tab(page, "Settings").click();
  await expect(title(page, "Settings")).toBeVisible();
  await tab(page, "Home").click();
  await expect(page.getByRole("region", { name: "Account balance" })).toBeVisible();
  expect(documents.length).toBe(loaded);
  expect(errors).toEqual([]);
});

test("Settings opens a separate planner and keeps reporting in Analytics", async ({ page }) => {
  await openPlanner(page, "/settings");
  const menu = page.locator(".settings-menu");
  await expect(menu.getByRole("link", { name: /Budgets & categories|Transaction history|Detailed reports|API tools/ })).toHaveCount(0);
  await menu.getByRole("link", { name: "Tasks & projects" }).click();
  await expect(title(page, "Tasks & projects")).toBeVisible();
  await expect(dock(page).locator("[aria-current]")).toHaveCount(0);
  const sections = page.getByRole("navigation", { name: "Tasks and projects sections" });
  await sections.getByRole("link", { name: "Projects", exact: true }).click();
  await expect(page).toHaveURL(/\/tasks\/projects$/);
  await page.getByRole("link", { name: "Back to Settings" }).click();
  await expect(title(page, "Settings")).toBeVisible();
});

test("Home More offers financial setup and projects without duplicating the entry actions", async ({ page }) => {
  await openPlanner(page);
  const more = page.getByRole("button", { name: "More", exact: true });
  const sheet = page.getByRole("dialog", { name: "More", exact: true });
  const actions = [
    ["Bill or subscription", "Bill or subscription"],
    ["Loan", "Add loan"],
    ["Savings goal", "Create goal"],
    ["Budget", "Create budget"],
    ["Account", "Add account"],
    ["Project", "Add project"],
  ];
  await more.click();
  await expect(sheet.getByRole("list").getByRole("button")).toHaveText(actions.map(([label]) => label));
  await expect(sheet.getByRole("button")).toHaveCount(actions.length + 1);
  await expect(sheet.getByRole("link")).toHaveCount(0);
  for (const [label, formTitle] of actions) {
    await sheet.getByRole("button", { name: label, exact: true }).click();
    const form = page.getByRole("dialog", { name: formTitle, exact: true });
    await expect(form).toBeVisible();
    await form.getByRole("button", { name: "Close", exact: true }).click();
    if (label !== actions.at(-1)?.[0]) await more.click();
  }
});

test("addresses open the matching tab", async ({ page }) => {
  await openPlanner(page, "/money/loans");
  await expect(page.getByRole("heading", { name: "Loan balances" })).toBeVisible();
  await expect(tab(page, "Settings")).toHaveAttribute("aria-current", "page");
  await page.goto("/calendar");
  await expect(page.getByRole("button", { name: "Next month" })).toBeVisible();
  await expect(tab(page, "Home")).toHaveAttribute("aria-current", "page");
  await page.goto("/reports");
  await expect(page.getByRole("heading", { name: "Cash flow" })).toBeVisible();
  await page.goto("/tasks?focus=t5");
  await expect(page.getByRole("dialog", { name: "Task number 5" })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page).toHaveURL(/\/tasks$/);
  await page.goto("/settings?tab=api");
  await expect(title(page, "API tools")).toBeVisible();
});

test("a section that fails leaves the others working", async ({ page }) => {
  await openPlanner(page, "/", { "reports/cash-flow": {} });
  await expect(page.getByRole("button", { name: /View Safe to Spend/ })).toBeVisible();
  await tab(page, "Analytics").click();
  await expect(page.getByText("This section couldn’t be displayed.")).toBeVisible();
  await tab(page, "Home").click();
  await expect(page.getByRole("region", { name: "Account balance" })).toBeVisible();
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

test("income saves on one sheet without a category", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  await openPlanner(page);
  await page.getByRole("button", {name:"Income",exact:true}).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toHaveCount(1);
  await expect(sheet.getByText("Category", {exact:true})).toHaveCount(0);
  await expect(sheet.getByLabel("Date")).toHaveValue(day);
  await sheet.getByLabel("Income source").fill("Consulting");
  await sheet.getByRole("button", {name:"9", exact:true}).click();
  await sheet.getByRole("button", {name:"Save",exact:true}).click();
  await expect(sheet.getByText("Income saved")).toBeVisible();
  expect(posts.at(-1)?.body).toEqual({kind:"income",account:"a1",payee:"Consulting",amount:"9.00",date:day});
});

test("Glass keeps the posted account balance through confirmation and reload", async ({page}) => {
  await page.setViewportSize({width:390,height:844});
  const bank = { ...account };
  const savings = { ...account, id:"a2", name:"Savings", subtype:"savings", balance:"26650.00" };
  await openPlanner(page, "/", {
    me: { id:"u1", timezone:"UTC", currency:"USD", theme:"glass", card_design:"silk", cycle_start:1 },
    "money/accounts": list([savings, bank]),
  });
  const balance = page.locator(".balance-number");
  await expect(balance).toHaveText("USD 4,200.00");
  const link = page.locator(".home-payments .inline-link");
  await link.hover();
  await expect(link).toHaveCSS("text-decoration-line", "none");
  await expect(link).not.toHaveCSS("box-shadow", "none");
  await page.getByRole("button", {name:"Income", exact:true}).click();
  const sheet = page.getByRole("dialog");
  await sheet.getByLabel("Income source").fill("Consulting");
  for (const name of ["1","5"]) await sheet.getByRole("button", {name, exact:true}).click();

  // Only the ledger has caught up. Today's allowance still carries the old balance.
  bank.balance = "4215.00";
  await sheet.getByRole("button", {name:"Save", exact:true}).click();
  await expect(sheet.getByRole("heading", {name:"Complete", exact:true})).toBeVisible();
  await expect(sheet.locator("form")).toHaveCount(0);
  await expect(sheet.locator(".receipt-heading strong")).toHaveText("USD 15.00");
  await expect(sheet.locator("dl")).toContainText("Main bank");
  await expect(sheet.locator("dl")).toContainText("Consulting");
  await expect(balance).toHaveText("USD 4,215.00");
  expect(posts.map(post => post.body.account)).toEqual(["a1"]);
  await sheet.getByRole("button", {name:"Close", exact:true}).click();
  await expect(sheet).toHaveCount(0);
  await page.reload();
  await expect(balance).toHaveText("USD 4,215.00");
});

test("long dropdowns scroll and close without dismissing the sheet", async ({page}) => {
  await page.setViewportSize({width:375,height:780});
  await openPlanner(page, "/", {"money/categories": list(Array.from({length:10},(_,i)=>({id:"c"+i,name:"Category "+i,parent:null})))});
  await page.getByRole("button",{name:"Expense",exact:true}).click();
  const sheet = page.getByRole("dialog");
  const category = sheet.getByRole("combobox",{name:"Category"});
  await category.click();
  const listbox = sheet.getByRole("listbox");
  await expect(listbox).toBeVisible();
  expect(await listbox.evaluate(el => el.clientHeight <= 5 * 44 && el.scrollHeight > el.clientHeight)).toBe(true);
  await sheet.getByRole("button", {name:"Close options"}).click();
  await expect(listbox).toBeHidden();
  await category.click();
  await sheet.getByLabel("Paid to").click();
  await expect(listbox).toBeHidden();
  await expect(sheet).toBeVisible();
});

test("phone keypad records an expense", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPlanner(page);
  await page.getByRole("button", { name: "Expense", exact: true }).click();
  const sheet = page.getByRole("dialog");
  await expect(sheet).toHaveAccessibleName("Add expense");
  await expect(sheet.getByRole("group", { name: "Entry type" })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Continue" })).toHaveCount(0);
  await expect(sheet.getByRole("button", { name: "Save", exact:true })).toBeDisabled();
  await expect(sheet.getByRole("button", { name: /^(Plus|Minus|Multiply|Divide)$/ })).toHaveCount(0);
  for (const key of ["2", "8", "6"]) await sheet.getByRole("button", { name: key, exact: true }).click();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "output/phone-numpad.png" });
  await page.keyboard.type(".5");
  await expect(sheet.getByRole("status", { name: "Amount" })).toContainText("286.5");
  await sheet.getByLabel("Paid to").fill("Market");
  await sheet.getByRole("radio", { name: "Food" }).check();
  await page.screenshot({ path: "output/phone-details.png" });
  await sheet.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Expense saved")).toBeVisible();
  await page.waitForTimeout(500);
  await page.screenshot({ path: "output/phone-saved.png" });
  expect(posts.find((post) => post.path === "money/transactions")?.body).toMatchObject({ kind: "expense", account: "a1", amount: "286.50", payee: "Market", category: "c1" });
  await page.getByRole("button", {name:"Dismiss confirmation"}).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});

test("a tap opens bill options and a hold records the outstanding amount once", async ({page}) => {
  await openPlanner(page, "/settings/bills", {
    "money/occurrences": list([{id:"o1", name:"Internet", account:"a1", kind:"bill", status:"open",
      due:day, payment_status:"partially_paid", amount:"80.00", remaining:"60.00"}]),
  });
  const bill = page.getByRole("button", {name:/Internet.*Main bank/});
  await bill.click();
  await expect(page.getByRole("dialog", {name:/Record payment/})).toBeVisible();
  await page.getByRole("button", {name:"Close", exact:true}).click();
  expect(posts).toHaveLength(0);
  await bill.hover();
  await page.mouse.down();
  await expect.poll(() => posts.length).toBe(1);
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  expect(posts).toEqual([{ path:"money/settlements", body:{occurrence:"o1", account:"a1", amount:"60.00", date:day} }]);
});

test("loan history stays in Settings", async ({page}) => {
  await openPlanner(page, "/settings/loans");
  const history = page.waitForRequest(request => {
    const url = new URL(request.url());
    return url.pathname.endsWith("/money/transactions/") && url.searchParams.get("kind") === "loan";
  });
  await page.getByRole("link", {name:"History", exact:true}).click();
  await history;
  await expect(title(page,"Loan history")).toBeVisible();
  await expect(tab(page,"Settings")).toHaveAttribute("aria-current","page");
  await page.getByRole("link", {name:"Back to Loans"}).click();
  await expect(title(page,"Loans")).toBeVisible();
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
    { type: "Account", target: /^Mobile wallet$/,
      path: "money/transactions/transfer", body: { source: "a1", destination: "a2", date: day } },
    { type: "Goal", target: /^Emergency fund$/,
      path: "money/allocations", body: { account: "a1", goal: "g1" } },
    { type: "Project", target: /^Desk project$/,
      path: "money/allocations", body: { account: "a1", goal: "g2", destination: "a2" }, move: true },
    { type: "Loan", target: /^Family loan/,
      path: "money/settlements", body: { account: "a1", loan: "l1", date: day } },
    { type: "Bill", target: /^Internet bill/,
      path: "money/settlements", body: { account: "a1", occurrence: "o1", date: day } },
  ];
  for (const destination of cases) {
    await page.getByRole("button", { name: "Transfer", exact: true }).click();
    const sheet = page.getByRole("dialog", { name: "Record transfer", exact: true });
    await expect(sheet.getByRole("group", { name: "Entry type" })).toHaveCount(0);
    await sheet.getByRole("button", { name: "2", exact: true }).click();
    await sheet.getByRole("button", { name: "5", exact: true }).click();
    await sheet.getByRole("radio", {name:destination.type, exact:true}).check();
    await expect(sheet).toBeInViewport({ ratio: 1 });
    await sheet.getByRole("combobox", {name:"To", exact:true}).click();
    await sheet.getByRole("option", { name: destination.target }).click();
    if (destination.move) {
      await sheet.getByRole("combobox", { name: "Move to account (optional)", exact: true }).click();
      await sheet.getByRole("option", { name: "Mobile wallet", exact: true }).click();
    }
    await sheet.getByRole("button", { name: "Save", exact: true }).click();
    await expect(page.getByRole("button", {name:"Dismiss confirmation"})).toBeVisible();
    expect(posts.at(-1)).toEqual({ path: destination.path, body: { ...destination.body, amount: "25.00" } });
    await page.getByRole("button", {name:"Dismiss confirmation"}).click();
  }
});

test("phone sheets stay in place and amounts edit inline", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPlanner(page);
  await page.getByRole("button", { name: "More", exact: true }).click();
  await page.waitForTimeout(500);
  const menu = page.getByRole("dialog", { name: "More" });
  expect(await menu.evaluate(el => el.clientHeight)).toBe(await menu.locator(".dialog-inner").evaluate(el => el.clientHeight));
  await page.screenshot({ path: "output/phone-add.png" });
  await page.getByRole("button", { name: "Loan", exact: true }).click();
  await page.getByLabel("Principal").fill("90.00");
  await expect(page.getByRole("dialog")).toHaveCount(1);
  await expect(page.getByRole("switch", { name:"Post the new loan to this account" })).not.toBeChecked();
  await page.getByRole("radio", {name:"Owed to me"}).check();
  const box = (await page.getByRole("dialog").locator(".dialog-header").boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + 12);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2, box.y + 220, { steps: 5 });
  await page.mouse.up();
  await expect(page.getByRole("dialog")).toBeVisible();
  await expect(page.getByLabel("Principal")).toHaveValue("90.00");
  await page.getByRole("button", {name:"Close",exact:true}).click();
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
  await expect(tab(page, "Settings")).toHaveAttribute("aria-current", "page");
  await swipe(100, 300, 600);
  await expect(tab(page, "Home")).toHaveAttribute("aria-current", "page");
  await page.evaluate(() => document.querySelector(".workspace")!.setAttribute("data-theme", "light"));
  await page.waitForTimeout(500);
  await page.screenshot({ path: "output/phone-light.png" });
  await page.evaluate(() => history.pushState(null, "", "/money/goals"));
  await expect(title(page, "Savings goals")).toBeInViewport({ ratio: 1 });
  await page.waitForTimeout(600);
  await page.screenshot({ path: "output/phone-goals.png" });
});

test("account history, budgets and calendar are reachable from the three tabs", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await openPlanner(page);
  await page.getByRole("link", { name: "Calendar" }).click();
  await expect(title(page, "Calendar")).toBeVisible();
  await expect(page.getByRole("button", { name: /Dentist/ })).toBeVisible();
  await tab(page, "Settings").click();
  await page.getByRole("link", { name: "Accounts" }).click();
  await page.getByRole("link", { name: /Main bank/ }).click();
  await page.getByRole("link", { name: "Account history" }).click();
  await expect(page).toHaveURL(/\/reports\/transactions\?account=a1$/);
  await expect(tab(page, "Analytics")).toHaveAttribute("aria-current", "page");
  await page.getByRole("link", { name: "Budgets", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Budget limits" })).toBeVisible();
  await page.getByRole("button", { name: "Categories", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Categories" })).toBeVisible();
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page).toHaveURL(/\/reports\/budgets$/);
  await expect(tab(page, "Analytics")).toHaveAttribute("aria-current", "page");
  await tab(page, "Settings").click();
  await expect(title(page, "Settings")).toBeVisible();
  await expect(page).toHaveURL(/\/settings$/);
});

for (const oldPath of ["/settings/budgets", "/settings?tab=budgets"]) {
  test(`old budget address ${oldPath} leaves Settings accessible`, async ({ page }) => {
    await openPlanner(page, oldPath);
    await expect(page).toHaveURL(/\/reports\/budgets$/);
    await expect(page.getByRole("heading", { name: "Budget limits" })).toBeVisible();
    await tab(page, "Settings").click();
    await expect(title(page, "Settings")).toBeVisible();
  });
}

const screens = [["home", "/"], ["reports", "/reports"], ["accounts", "/settings/accounts"], ["transactions", "/reports/transactions"], ["calendar", "/calendar"],
  ["bills", "/settings/bills"], ["loans", "/settings/loans"], ["goals", "/settings/goals"], ["budgets", "/reports/budgets"],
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
